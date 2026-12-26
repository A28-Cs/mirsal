// VIORA — Channex channel connection requests (طلب المزامنة)
//
// This is the engine behind ChannelConnectionRequest: an operating company asks
// for one of its properties to be distributed on one OTA, and a platform admin
// fulfils that request from /channels.
//
// WHY A REQUEST AT ALL. Channex cannot discover a client's listings. Connecting
// Booking.com/Expedia/Agoda needs THAT client's own OTA identifier (`hotel_id` /
// hotel code / account credentials); connecting Airbnb needs the host to approve
// an OAuth link from their own Airbnb account. Only the client has those. But
// the Channex console those values get typed into is VIORA's own account — the
// client must never be handed access to it. So the client supplies the data and
// an admin performs the action: exactly the split this module implements.
//
// FULFILMENT IS MANUAL, ON PURPOSE (changed 2026-08-23). VIORA no longer creates
// or activates channels through the Channex API. The admin opens the property in
// the Channex console and does the connection there:
//   - credentials platform — paste the identifier the client submitted and fill
//     whatever else that adapter asks for;
//   - OAuth platform (Airbnb) — mint the connection link there, paste it back
//     into the request, and the client approves it from their own account.
// The one-button pipeline that used to do all of this (create property → room
// types → validate → create channel → activate → sync) is gone: every OTA needs
// mapping decisions and extranet steps that only a human on the Channex console
// can see, and a pipeline that "succeeded" into a half-mapped channel was worse
// than no automation at all.
//
// WHAT IS STILL AUTOMATIC. Two things, and they matter:
//   - `ensureChannexProperty` — provisioning the property itself («ربط»), plus
//     `fullSync` («مزامنة كاملة»), so the room types and rate plans the admin
//     has to map against already exist before they open Channex;
//   - `detectChannelForRequest` / `reconcileOpenRequests` — noticing that the
//     channel now exists and flipping the request to «متصل» on its own.
//
// WHAT IS NOT, AND CANNOT BE. Whatever happens on the OTA's OWN extranet —
// the client enabling Channex as their connectivity provider there. That is the
// client's step on a system we have no API into; the UI states it rather than
// pretending otherwise.

import { prisma } from '@/lib/prisma';
import type { ChannelRequestStatus, Prisma } from '@prisma/client';
import {
  ChannexChannelManagerProvider,
  type ChannexAdapter,
  type ChannexAdapterParam,
} from './providers/channex';
import { resolveChannexConfig } from '@/lib/settings/app-settings';
import { seal, open } from '@/lib/settings/secret-box';
import {
  safeNotify,
  createNotification,
  channelRequestConnectedNotification,
} from '@/lib/notifications/create';

/** How long the adapter catalogue is reused before re-asking Channex. */
const ADAPTER_CACHE_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Settings: sealing, opening, masking
// ---------------------------------------------------------------------------

/** Param types whose value is a credential and must never be stored in the clear. */
const SECRET_PARAM_TYPES = new Set(['password', 'secret']);

/** Which of an adapter's params hold secrets. */
export function secretKeysOf(adapter: ChannexAdapter): string[] {
  return adapter.params.filter((p) => SECRET_PARAM_TYPES.has(p.type)).map((p) => p.key);
}

/**
 * Encrypt the secret-typed entries of a settings object for storage. Uses the
 * same box that protects the Channex API key itself (`lib/settings/secret-box`),
 * so a leaked DB dump yields no OTA passwords.
 */
export function sealSettings(
  settings: Record<string, string>,
  secretKeys: string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  const secrets = new Set(secretKeys);
  for (const [key, value] of Object.entries(settings)) {
    out[key] = secrets.has(key) && value ? seal(value) : value;
  }
  return out;
}

/** Decrypt a stored settings object back to what the operator actually typed. */
export function openSettings(
  stored: Prisma.JsonValue,
  secretKeys: string[],
): Record<string, string> {
  const raw = (stored ?? {}) as Record<string, unknown>;
  const secrets = new Set(secretKeys);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const s = typeof value === 'string' ? value : String(value ?? '');
    if (!secrets.has(key) || !s) {
      out[key] = s;
      continue;
    }
    const result = open(s);
    // A decrypt failure must not masquerade as an empty field — the pipeline
    // would then create a channel with blank credentials and "succeed".
    if (result.value === null) throw new Error(`settings_decrypt_failed:${key}`);
    out[key] = result.value;
  }
  return out;
}

/**
 * The settings as they may leave the server: secret values collapsed to a
 * fixed-width mask (never a length-revealing one), everything else verbatim.
 */
export function maskSettings(
  stored: Prisma.JsonValue,
  secretKeys: string[],
): { settings: Record<string, string>; maskedKeys: string[] } {
  const raw = (stored ?? {}) as Record<string, unknown>;
  const secrets = new Set(secretKeys);
  const settings: Record<string, string> = {};
  const maskedKeys: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    const s = typeof value === 'string' ? value : String(value ?? '');
    if (secrets.has(key) && s) {
      settings[key] = '••••••••';
      maskedKeys.push(key);
    } else {
      settings[key] = s;
    }
  }
  return { settings, maskedKeys };
}

// ---------------------------------------------------------------------------
// Adapter catalogue
// ---------------------------------------------------------------------------

let adapterCache: { at: number; adapters: ChannexAdapter[] } | null = null;

/**
 * Fallback catalogue used only when Channex is unconfigured or unreachable.
 *
 * Deliberately small and always flagged `stale` to the caller: the real list is
 * 120+ adapters with their exact field requirements, straight from Channex.
 * This exists so the request form degrades to "the obvious few" instead of an
 * empty dropdown — never as a source of truth. Codes and param keys below mirror
 * the live catalogue exactly, so a request submitted against the fallback is
 * still executable once Channex is reachable again.
 */
function textParam(
  key: string,
  title: string,
  position: number,
): ChannexAdapterParam {
  return { key, position, type: 'string', title, hidden: false, required: true };
}

/** Every adapter asks for a notification email behind a boolean, so share it. */
const NOTIFY_PARAMS: ChannexAdapterParam[] = [
  {
    key: 'send_email_notifications',
    position: 1,
    type: 'boolean',
    title: 'Send Property Notification',
    default: 'false',
    hidden: false,
    required: false,
  },
  {
    key: 'email',
    position: 2,
    type: 'string',
    title: 'Property Email',
    hidden: false,
    hideWhen: { field: 'send_email_notifications', equals: 'false' },
    required: true,
  },
];

const FALLBACK_ADAPTERS: ChannexAdapter[] = [
  {
    code: 'BookingCom',
    title: 'Booking.com',
    kind: 'meta',
    params: [textParam('hotel_id', 'Hotel ID', 0), ...NOTIFY_PARAMS],
    rateParams: null,
    propertyMapping: 'single',
    mappingMode: 'room_rate_multioccupancy',
    oauth: false,
  },
  {
    code: 'Expedia',
    title: 'Expedia',
    kind: 'meta',
    params: [textParam('hotel_id', 'Hotel ID', 0), ...NOTIFY_PARAMS],
    rateParams: null,
    propertyMapping: 'single',
    mappingMode: 'room_rate_multioccupancy',
    oauth: false,
  },
  {
    code: 'Agoda',
    title: 'Agoda',
    kind: 'meta',
    params: [textParam('hotel_id', 'Hotel ID', 0), ...NOTIFY_PARAMS],
    rateParams: null,
    propertyMapping: 'single',
    mappingMode: 'room_rate_multioccupancy',
    oauth: false,
  },
  {
    code: 'HomeAway',
    title: 'Vrbo / HomeAway',
    kind: 'meta',
    params: [textParam('hotel_code', 'Hotel Code', 0), ...NOTIFY_PARAMS],
    rateParams: null,
    propertyMapping: 'single',
    mappingMode: 'room_rate_multioccupancy',
    oauth: false,
  },
  {
    code: 'AirBNB',
    title: 'Airbnb',
    kind: 'ota',
    params: [
      { key: 'code', position: 0, type: 'hidden', title: 'Token Code', hidden: true, required: false },
      {
        key: 'min_stay_type',
        position: 1,
        type: 'switch',
        title: 'Min Stay Type',
        default: 'Arrival',
        options: [
          { value: 'Arrival', label: 'Arrival' },
          { value: 'Through', label: 'Through' },
        ],
        hidden: false,
        required: false,
      },
      ...NOTIFY_PARAMS.map((p) => ({ ...p, position: p.position + 1 })),
    ],
    rateParams: null,
    propertyMapping: 'multiple',
    mappingMode: 'listing',
    oauth: true,
  },
];

/**
 * The platform catalogue for the request form. `stale: true` means these are the
 * fallback entries above, not Channex's live list — the UI says so rather than
 * letting an operator submit against a guessed field schema unknowingly.
 */
export async function listAdapters(
  opts?: { refresh?: boolean },
): Promise<{ adapters: ChannexAdapter[]; stale: boolean }> {
  if (!opts?.refresh && adapterCache && Date.now() - adapterCache.at < ADAPTER_CACHE_MS) {
    return { adapters: adapterCache.adapters, stale: false };
  }

  const cfg = await resolveChannexConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.apiKey) {
    return { adapters: FALLBACK_ADAPTERS, stale: true };
  }

  try {
    const provider = new ChannexChannelManagerProvider({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey });
    const adapters = await provider.listChannelAdapters();
    if (adapters.length === 0) return { adapters: FALLBACK_ADAPTERS, stale: true };
    adapterCache = { at: Date.now(), adapters };
    return { adapters, stale: false };
  } catch (err) {
    console.error('[channex] listChannelAdapters failed:', err);
    // Serve a stale-but-real catalogue over the guessed one when we have it.
    if (adapterCache) return { adapters: adapterCache.adapters, stale: true };
    return { adapters: FALLBACK_ADAPTERS, stale: true };
  }
}

/** One adapter by code, or null when Channex doesn't know it. */
export async function findAdapter(code: string): Promise<ChannexAdapter | null> {
  const { adapters } = await listAdapters();
  return adapters.find((a) => a.code === code) ?? null;
}

/** Reset the in-process adapter cache (tests + the admin "refresh" action). */
export function __resetAdapterCache(): void {
  adapterCache = null;
}

// ---------------------------------------------------------------------------
// Channex property provisioning
// ---------------------------------------------------------------------------

/**
 * Make sure a VIORA property exists in Channex, creating it on first use, and
 * return its Channex id.
 *
 * Extracted from POST /api/channel-manager/channex/properties so the connect
 * button and the request pipeline provision identically — a second copy would
 * drift on the very fields (currency/timezone/country) that decide whether ARI
 * pushes are accepted.
 */
export async function ensureChannexProperty(
  vioraPropertyId: string,
): Promise<{ ok: true; channexPropertyId: string; created: boolean } | { ok: false; error: string }> {
  const property = await prisma.property.findUnique({ where: { id: vioraPropertyId } });
  if (!property) return { ok: false, error: 'property_not_found' };
  if (property.channexPropertyId) {
    return { ok: true, channexPropertyId: property.channexPropertyId, created: false };
  }

  const cfg = await resolveChannexConfig();
  if (!cfg.enabled || !cfg.apiKey || !cfg.baseUrl) {
    return { ok: false, error: 'channex_not_configured' };
  }

  const provider = new ChannexChannelManagerProvider({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey });
  const result = await provider.createProperty({
    title: property.nameAr || property.name,
    city: property.city,
    address: property.address,
  });
  if (!result.ok) return { ok: false, error: result.error };

  await prisma.property.update({
    where: { id: property.id },
    data: { channexPropertyId: result.propertyId },
  });
  console.log(`[channex] property connected: viora=${property.id} channex=${result.propertyId}`);

  return { ok: true, channexPropertyId: result.propertyId, created: true };
}

// ---------------------------------------------------------------------------
// Reconciliation — how a manual connection becomes «متصل»
// ---------------------------------------------------------------------------

/** Statuses an admin (or this reconciler) may still act on. */
const ACTIONABLE = new Set<ChannelRequestStatus>([
  'pending',
  'awaiting_link',
  'link_sent',
  'in_progress',
  'failed',
]);

export interface DetectResult {
  /** False only when Channex itself could not be reached or is unconfigured. */
  ok: boolean;
  /** True when the request's stored state actually moved. */
  changed: boolean;
  status?: string;
  channexChannelId?: string;
  error?: string;
}

/**
 * Ask Channex whether the channel this request is waiting for now exists, and
 * move the request to match.
 *
 * This is the ONLY thing that turns a request «متصل», because it is the only
 * thing that can be true for both halves of the manual flow:
 *   - credentials platform — the admin created the channel by hand in Channex
 *     using the identifier the client submitted;
 *   - OAuth platform — the host approved the pasted link on their own account
 *     and Channex created the channel for them.
 * Neither produces a callback we own, so VIORA looks rather than listens.
 *
 * A channel that exists but is not activated is NOT connected: nothing is being
 * exchanged yet. It parks at `in_progress` with the id recorded, so the next
 * sweep finishes the job the moment the admin activates it in Channex.
 */
export async function detectChannelForRequest(requestId: string): Promise<DetectResult> {
  const req = await prisma.channelConnectionRequest.findUnique({
    where: { id: requestId },
    include: { property: { select: { name: true, nameAr: true, channexPropertyId: true } } },
  });
  if (!req) return { ok: false, changed: false, error: 'not_found' };
  if (!ACTIONABLE.has(req.status)) return { ok: true, changed: false, status: req.status };

  const channexPropertyId = req.property.channexPropertyId;
  // No property in Channex yet means no channel can possibly be attached to it —
  // that's a waiting state, not a failure.
  if (!channexPropertyId) return { ok: true, changed: false, status: req.status };

  const cfg = await resolveChannexConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.apiKey) {
    return { ok: false, changed: false, error: 'channex_not_configured' };
  }

  const provider = new ChannexChannelManagerProvider({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey });
  const channels = await provider.listPropertyChannels(channexPropertyId);
  if (channels === null) return { ok: false, changed: false, error: 'channex_unreachable' };

  const match = pickChannel(channels, req.channelCode, req.channexChannelId);
  if (!match) return { ok: true, changed: false, status: req.status };

  const nextStatus = match.isActive ? 'connected' : 'in_progress';
  if (nextStatus === req.status && req.channexChannelId === match.id) {
    return { ok: true, changed: false, status: req.status, channexChannelId: match.id };
  }

  await prisma.channelConnectionRequest.update({
    where: { id: req.id },
    data: {
      status: nextStatus,
      channexChannelId: match.id,
      error: null,
      ...(nextStatus === 'connected' ? { reviewedAt: new Date() } : {}),
    },
  });

  if (nextStatus === 'connected') {
    await safeNotify(() =>
      createNotification(
        channelRequestConnectedNotification({
          userId: req.requestedById,
          propertyName: req.property.nameAr || req.property.name,
          channelTitle: req.channelTitle,
        }),
      ),
    );
  }

  return { ok: true, changed: true, status: nextStatus, channexChannelId: match.id };
}

/**
 * Choose the channel a request is waiting for.
 *
 * An id we already recorded wins outright — that channel IS this request, even
 * if the property later gained a second one for the same OTA. Otherwise match on
 * the adapter code, preferring an activated channel so a leftover inactive
 * duplicate can't hold a live connection at «جارٍ التنفيذ».
 */
function pickChannel(
  channels: Array<{ id: string; channel: string; isActive: boolean }>,
  channelCode: string,
  knownId: string | null,
): { id: string; isActive: boolean } | null {
  if (knownId) {
    const known = channels.find((c) => c.id === knownId);
    if (known) return known;
  }
  const sameAdapter = channels.filter((c) => c.channel === channelCode);
  if (sameAdapter.length === 0) return null;
  return sameAdapter.find((c) => c.isActive) ?? sameAdapter[0];
}

export interface ReconcileSummary {
  checked: number;
  changed: number;
  connected: number;
  /** Properties whose channel list could not be read this pass. */
  unreachable: number;
}

/**
 * Sweep every open request against Channex. Driven by the ARI sync worker cron,
 * which is what makes «تلقائياً يتحوّل لمتصل» true without anyone refreshing a
 * page — the admin's «تحقق الآن» button runs the same detection for one request.
 *
 * Grouped by Channex property so ten requests on one property cost one call, not
 * ten — Channex rate-limits per property.
 */
export async function reconcileOpenRequests(): Promise<ReconcileSummary> {
  const summary: ReconcileSummary = { checked: 0, changed: 0, connected: 0, unreachable: 0 };

  // Not named `open`: that's the secret-box import this module already uses.
  const openRequests = await prisma.channelConnectionRequest.findMany({
    where: {
      status: { in: [...ACTIONABLE] },
      property: { channexPropertyId: { not: null } },
    },
    select: { id: true, propertyId: true },
    orderBy: { createdAt: 'asc' },
  });
  if (openRequests.length === 0) return summary;

  // Properties Channex refused this pass: skip their remaining requests rather
  // than hammering an endpoint that just failed.
  const deadProperties = new Set<string>();

  for (const row of openRequests) {
    if (deadProperties.has(row.propertyId)) continue;
    summary.checked += 1;
    const result = await detectChannelForRequest(row.id);
    if (!result.ok) {
      deadProperties.add(row.propertyId);
      summary.unreachable += 1;
      continue;
    }
    if (result.changed) {
      summary.changed += 1;
      if (result.status === 'connected') summary.connected += 1;
    }
  }

  return summary;
}
