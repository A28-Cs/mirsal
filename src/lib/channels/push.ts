// VIORA — Outbound iCal push (bi-directional sync, export half)
//
// The inbound half (src/app/api/channels/sync) PULLS external feeds into VIORA.
// This module PUSHES VIORA's authoritative availability back OUT to external
// platforms so a stay booked in VIORA immediately blocks the same nights on
// Airbnb / Booking.com / Agoda and prevents double bookings.
//
// Delivery model
// --------------
// Most OTAs subscribe to our export feed (GET /api/ical/[unitId]) and pull it
// on their own schedule — for those, "pushing" means the feed is regenerated
// and ready, and (when the platform exposes a ping/refresh webhook) we POST the
// fresh .ics to it. The publish endpoint per platform is configured via env:
//
//   CHANNEL_PUSH_ENDPOINT_AIRBNB, CHANNEL_PUSH_ENDPOINT_BOOKING_COM, ...
//   CHANNEL_PUSH_ENDPOINT        (generic fallback for all platforms)
//
// When no endpoint is configured the push is a no-op success ("feed prepared
// for pull") — the export URL is still live and correct. This keeps the whole
// mechanism testable offline while remaining production-ready.

import { generateUnitICal } from '@/lib/ical';
import {
  getBookingsForUnit,
  getUnitLabel,
  getChannelLinksForUnit,
} from '@/lib/server-data';
import { resolveChannelRate } from '@/lib/channels/pricing';
import { getUnitBusyBookings } from '@/lib/availability';
import { isDatabaseEnabled } from '@/lib/db';
import { dbUpdateChannelPushStatus, dbUpdateChannelRateStatus } from '@/lib/repository';
import { pushToAlmosafer } from '@/lib/channels/almosafer';
import { isApiChannel } from '@/types';
import type { ChannelLink } from '@/types';

export interface PushResult {
  ok: boolean;
  /** How many busy events were published in the feed. */
  exportedCount: number;
  /** Arabic status message suitable for the channel-link row / UI. */
  message: string;
  /** True when the .ics was actually delivered to an external endpoint. */
  delivered: boolean;
  /** The generated iCal payload (returned for previews / tests). */
  ics: string;
}

/** Normalize a platform into the env-var suffix (AIRBNB, BOOKING_COM, ...). */
function envSuffix(platform: string): string {
  return platform.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

/** Resolve the configured publish endpoint for a platform, if any. */
export function resolvePushEndpoint(platform: string): string | undefined {
  return (
    process.env[`CHANNEL_PUSH_ENDPOINT_${envSuffix(platform)}`] ||
    process.env.CHANNEL_PUSH_ENDPOINT ||
    undefined
  );
}

/**
 * Build VIORA's current availability feed for a unit and deliver it to the
 * external platform. Pure of any persistence — the caller records the outcome
 * on the channel_links row via dbUpdateChannelPushStatus.
 */
export async function pushUnitAvailability(params: {
  unitId: string;
  platform: ChannelLink['platform'] | string;
  /** When true, also push the unit's nightly rate (Price Sync). */
  priceSync?: boolean;
  /** External listing id for API channels (Almosafer). */
  externalListingId?: string;
}): Promise<PushResult> {
  const { unitId, platform, priceSync } = params;

  const bookings = await getBookingsForUnit(unitId);
  const label = await getUnitLabel(unitId);
  const busy = getUnitBusyBookings(bookings, unitId);
  // Price Sync: resolve the unit's nightly rate THROUGH the pricing engine
  // (seasonal/commission-aware) and embed it in the feed / API payload when
  // the link opted into price sync.
  const resolved = priceSync
    ? await resolveChannelRate(unitId, platform as ChannelLink['platform'])
    : undefined;
  const ratePerNight = resolved?.amount;
  const ics = generateUnitICal(label, unitId, bookings, { ratePerNight });

  // ---- API channels (Almosafer) go through their REST API, not iCal. ----
  if (isApiChannel(platform as ChannelLink['platform'])) {
    const busyRanges = busy.map((b) => ({ start: b.checkIn, end: b.checkOut }));
    const r = await pushToAlmosafer({
      externalListingId: params.externalListingId,
      unitId,
      busyRanges,
      ratePerNight,
    });
    return {
      ok: r.ok,
      exportedCount: busy.length,
      delivered: r.live && r.ok,
      message: r.message,
      ics,
    };
  }

  const endpoint = resolvePushEndpoint(String(platform));

  // No endpoint configured: the OTA pulls our export feed. The feed is fresh
  // and correct, so this is a successful (non-delivered) publish.
  if (!endpoint) {
    const priceNote = ratePerNight != null ? `، السعر ${ratePerNight} ريال` : '';
    return {
      ok: true,
      exportedCount: busy.length,
      delivered: false,
      message: `تم تجهيز التقويم للنشر (${busy.length} فترة محجوزة${priceNote}) — بانتظار سحب المنصة`,
      ics,
    };
  }

  // Endpoint configured: deliver the .ics to it (PUT is the common convention
  // for calendar ingestion; falls back cleanly on error).
  try {
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'X-Viora-Unit': unitId,
        'X-Viora-Platform': String(platform),
      },
      body: ics,
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        ok: false,
        exportedCount: busy.length,
        delivered: false,
        message: `فشل النشر إلى المنصة (HTTP ${res.status})`,
        ics,
      };
    }
    return {
      ok: true,
      exportedCount: busy.length,
      delivered: true,
      message: `تم النشر إلى ${platform} (${busy.length} فترة محجوزة)`,
      ics,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'انتهت مهلة الاتصال بالمنصة أثناء النشر'
        : 'تعذّر الاتصال بالمنصة أثناء النشر';
    return { ok: false, exportedCount: busy.length, delivered: false, message, ics };
  }
}

/**
 * Best-effort trigger: push a unit's fresh availability to every enabled
 * export/both channel link. Called after a booking is created/updated/deleted
 * so the change propagates outward immediately. Never throws — a failing push
 * must never break the booking mutation that triggered it. Returns how many
 * links were pushed successfully.
 */
export async function pushUnitToAllChannels(unitId: string): Promise<number> {
  try {
    const links = await getChannelLinksForUnit(unitId);
    const pushable = links.filter(
      (l) => l.enabled && (l.syncDirection === 'export' || l.syncDirection === 'both'),
    );
    let pushed = 0;
    for (const link of pushable) {
      const r = await pushUnitAvailability({
        unitId,
        platform: link.platform,
        priceSync: link.priceSyncEnabled,
        externalListingId: link.externalListingId,
      }).catch(() => null);
      if (isDatabaseEnabled() && r) {
        await dbUpdateChannelPushStatus(
          link.id,
          r.ok ? 'success' : 'error',
          r.message,
          r.exportedCount,
        ).catch(() => undefined);
        // Record the rate that was pushed when price sync is on (through the
        // pricing engine, so recorded == what was actually published).
        if (link.priceSyncEnabled && r.ok) {
          const resolved = await resolveChannelRate(unitId, link.platform).catch(
            () => undefined,
          );
          if (resolved) {
            await dbUpdateChannelRateStatus(link.id, resolved.amount).catch(
              () => undefined,
            );
          }
        }
      }
      if (r?.ok) pushed += 1;
    }
    return pushed;
  } catch {
    return 0;
  }
}
