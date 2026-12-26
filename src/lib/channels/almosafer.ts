// VIORA — Almosafer real-time API integration.
//
// Replaces the previous "manual entry" flow for Almosafer with a proper API
// channel: bookings and cancellations arrive in real time on the webhook
// listener (see /api/channels/webhook/[platform]) and availability/price is
// pushed back OUT via the Almosafer REST API.
//
// Config (env, all optional so dev/sandbox works without credentials):
//   ALMOSAFER_API_URL          Base REST URL of the Almosafer partner API.
//   ALMOSAFER_API_KEY          Bearer token for outbound calls.
//   ALMOSAFER_WEBHOOK_SECRET   Shared secret used to verify inbound webhooks
//                              (HMAC-SHA256 of the raw body, hex).
//
// When ALMOSAFER_API_URL / ALMOSAFER_API_KEY are absent the outbound client
// runs in "simulated" mode (logs + returns ok) so the whole flow is testable
// offline while remaining production-ready — flipping to live is env-only.

import { createHmac, timingSafeEqual } from 'crypto';
import type {
  NormalizedExternalBooking,
  ExternalBookingEvent,
} from './external-booking';

export interface AlmosaferConfig {
  apiUrl?: string;
  apiKey?: string;
  webhookSecret?: string;
}

/** Read Almosafer config from the environment. */
export function readAlmosaferConfig(): AlmosaferConfig {
  return {
    apiUrl: process.env.ALMOSAFER_API_URL || undefined,
    apiKey: process.env.ALMOSAFER_API_KEY || undefined,
    webhookSecret: process.env.ALMOSAFER_WEBHOOK_SECRET || undefined,
  };
}

/** True when live outbound API credentials are present. */
export function isAlmosaferLive(cfg = readAlmosaferConfig()): boolean {
  return Boolean(cfg.apiUrl && cfg.apiKey);
}

// ---------------------------------------------------------------------------
// Webhook signature verification
// ---------------------------------------------------------------------------

/**
 * Verify an Almosafer webhook signature: HMAC-SHA256(rawBody, secret) in hex,
 * compared in constant time. When no secret is configured (dev), verification
 * is skipped and returns true so the sandbox can exercise the flow.
 *
 * `linkSecret` (a per-link secret stored on the channel_links row) takes
 * precedence over the global env secret when provided.
 */
export function verifyAlmosaferSignature(
  rawBody: string,
  signature: string | null,
  opts: { linkSecret?: string; envSecret?: string } = {},
): boolean {
  const secret = opts.linkSecret || opts.envSecret || readAlmosaferConfig().webhookSecret;
  if (!secret) return true; // dev / unconfigured — accept.
  if (!signature) return false;

  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  // Normalize a possible "sha256=" prefix.
  const provided = signature.startsWith('sha256=') ? signature.slice(7) : signature;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Inbound payload normalization
// ---------------------------------------------------------------------------

/** Shape Almosafer sends (subset we consume; extra fields ignored). */
interface AlmosaferWebhookPayload {
  event?: string; // "booking.created" | "booking.updated" | "booking.cancelled"
  type?: string; // alternative field name some tenants use
  booking?: {
    id?: string;
    reference?: string;
    unit_id?: string;
    unitId?: string;
    property_ref?: string;
    guest?: { name?: string; phone?: string; email?: string };
    guest_name?: string;
    check_in?: string;
    check_out?: string;
    checkin?: string;
    checkout?: string;
    total?: number;
    total_amount?: number;
    guests?: number;
    cancel_reason?: string;
    status?: string;
  };
  // Some tenants flatten the booking onto the root.
  id?: string;
  unit_id?: string;
}

/** Map an Almosafer event string onto our lifecycle enum. */
function mapEvent(raw: string | undefined): ExternalBookingEvent | null {
  const e = (raw || '').toLowerCase();
  if (e.includes('cancel')) return 'cancelled';
  if (e.includes('updat') || e.includes('modif') || e.includes('amend')) return 'updated';
  if (e.includes('creat') || e.includes('new') || e.includes('confirm')) return 'created';
  return null;
}

/** Normalize a YYYY-MM-DD or ISO date-time down to YYYY-MM-DD. */
function toDay(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

/**
 * Normalize a raw Almosafer webhook body into VIORA's canonical model.
 * `unitId` may be resolved by the caller (e.g. via externalListingId) and
 * passed as a fallback when the payload omits it. Returns null when the event
 * type is unrecognised.
 */
export function normalizeAlmosaferWebhook(
  payload: AlmosaferWebhookPayload,
  fallbackUnitId?: string,
): NormalizedExternalBooking | null {
  const event = mapEvent(payload.event ?? payload.type ?? payload.booking?.status);
  if (!event) return null;

  const b = payload.booking ?? {};
  const externalUid =
    b.id || b.reference || payload.id || '';
  const unitId = b.unit_id || b.unitId || payload.unit_id || fallbackUnitId || '';
  const guestName = b.guest?.name || b.guest_name || 'ضيف Almosafer';

  return {
    externalUid: String(externalUid),
    unitId: String(unitId),
    source: 'almosafer',
    event,
    guestName,
    guestPhone: b.guest?.phone,
    guestEmail: b.guest?.email,
    checkIn: toDay(b.check_in ?? b.checkin) ?? '',
    checkOut: toDay(b.check_out ?? b.checkout) ?? '',
    totalAmount: b.total_amount ?? b.total,
    guestsCount: b.guests,
    cancelReason: b.cancel_reason,
    raw: payload,
  };
}

// ---------------------------------------------------------------------------
// Outbound API client (availability + price push)
// ---------------------------------------------------------------------------

export interface AlmosaferPushResult {
  ok: boolean;
  live: boolean;
  message: string;
}

/**
 * Push availability + optional nightly rate for a listing to Almosafer.
 * In simulated mode (no credentials) this logs and returns ok so the calling
 * push pipeline behaves identically online and offline.
 */
export async function pushToAlmosafer(params: {
  externalListingId?: string;
  unitId: string;
  busyRanges: Array<{ start: string; end: string }>;
  ratePerNight?: number;
  cfg?: AlmosaferConfig;
}): Promise<AlmosaferPushResult> {
  const cfg = params.cfg ?? readAlmosaferConfig();

  if (!isAlmosaferLive(cfg)) {
    return {
      ok: true,
      live: false,
      message: `تمت محاكاة النشر إلى Almosafer (${params.busyRanges.length} فترة${
        params.ratePerNight ? `، السعر ${params.ratePerNight} ريال` : ''
      })`,
    };
  }

  const listing = params.externalListingId || params.unitId;
  const url = `${cfg.apiUrl!.replace(/\/$/, '')}/listings/${encodeURIComponent(listing)}/calendar`;
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        availability: params.busyRanges.map((r) => ({
          from: r.start,
          to: r.end,
          status: 'blocked',
        })),
        ...(params.ratePerNight != null
          ? { rate: { amount: params.ratePerNight, currency: 'SAR' } }
          : {}),
      }),
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, live: true, message: `فشل النشر إلى Almosafer (HTTP ${res.status})` };
    }
    return {
      ok: true,
      live: true,
      message: `تم النشر إلى Almosafer (${params.busyRanges.length} فترة${
        params.ratePerNight ? `، السعر ${params.ratePerNight} ريال` : ''
      })`,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'انتهت مهلة الاتصال بـ Almosafer'
        : 'تعذّر الاتصال بـ Almosafer';
    return { ok: false, live: true, message };
  }
}
