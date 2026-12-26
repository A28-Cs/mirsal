// VIORA — inbound channel sync engine.
//
// The ONE implementation of "pull a channel's iCal feed and apply it to a
// unit's calendar". Both entry points call it:
//
//   POST /api/channels/sync       — one link, triggered from the UI
//   POST /api/channels/sync/all   — every link, triggered by the scheduler
//
// They used to carry two hand-copied versions of this logic, and they had
// already drifted: only the per-unit route ran cancellation detection, so the
// cron sweep — the actual production path — never processed a cancellation.
// Keeping the behaviour here means that cannot happen again.
//
// The full inbound pass, in order:
//   1. Validate the feed URL (SSRF guard) and fetch it.
//   2. Parse the VEVENTs.
//   3. Plan: new stays / upstream date changes / conflicts (planFeedImport).
//   4. Persist the plan.
//   5. Diff for cancellations and run the cancellation engine.
//   6. Push fresh availability back out so the change reaches sibling channels.

import { parseICal, type ParsedEvent } from '@/lib/ical';
import { isDatabaseEnabled } from '@/lib/db';
import { getBookingsForUnit } from '@/lib/server-data';
import {
  dbImportBookings,
  dbUpdateImportedBookingDates,
  type ImportRow,
} from '@/lib/repository';
import {
  planFeedImport,
  detectCancellations,
  canDetectCancellations,
  sourceForPlatform,
  type ImportedBooking,
} from '@/lib/channels/reconcile';
import { processCancellations } from '@/lib/channels/cancellation-engine';
import { pushUnitToAllChannels } from '@/lib/channels/push';
import { enqueueAvailabilitySync } from '@/lib/channel-manager/channex-sync';
import { assertSafeFeedUrl } from '@/lib/channels/feed-url';

/** How long we are willing to wait on one channel's feed. */
const FEED_TIMEOUT_MS = 15_000;

export interface SyncPersistResult {
  imported: number;
  /** Upstream date changes applied to existing imported bookings. */
  updated: number;
  /** Events that clashed with another stay and were not applied. */
  skipped: number;
}

export interface SyncCancelResult {
  processed: number;
  tasksCancelled: number;
  unitIds: string[];
}

export interface SyncFeedResult {
  ok: boolean;
  /** Arabic error, present only when ok is false. */
  error?: string;
  /** Suggested HTTP status when ok is false. */
  status?: number;
  /** Raw parsed feed events (returned for the client/demo mode). */
  events: ParsedEvent[];
  count: number;
  /** Present only when the database is enabled. */
  persisted: SyncPersistResult | null;
  cancelled: SyncCancelResult | null;
  /**
   * False when cancellation detection was deliberately skipped because the
   * platform has no dedicated BookingSource (vrbo / other).
   */
  cancellationScanned: boolean;
}

function fail(error: string, status: number): SyncFeedResult {
  return {
    ok: false,
    error,
    status,
    events: [],
    count: 0,
    persisted: null,
    cancelled: null,
    cancellationScanned: false,
  };
}

/** Fetch and parse one feed. Separated so the failure modes stay readable. */
async function fetchFeed(
  icalUrl: string,
): Promise<{ ok: true; events: ParsedEvent[] } | { ok: false; error: string; status: number }> {
  const guard = await assertSafeFeedUrl(icalUrl);
  if (!guard.ok || !guard.url) {
    return { ok: false, error: guard.error ?? 'رابط iCal غير صالح', status: 400 };
  }

  let res: Response;
  try {
    res = await fetch(guard.url.toString(), {
      headers: { Accept: 'text/calendar, text/plain, */*' },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
      cache: 'no-store',
      redirect: 'error', // a redirect could aim at an internal host post-check
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    return {
      ok: false,
      error: timedOut ? 'انتهت مهلة الاتصال بالقناة' : 'فشل الاتصال بالقناة الخارجية',
      status: 502,
    };
  }

  if (!res.ok) {
    return { ok: false, error: `تعذّر جلب التقويم (HTTP ${res.status})`, status: 502 };
  }

  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) {
    return { ok: false, error: 'الرابط لا يشير إلى ملف تقويم iCal صالح', status: 422 };
  }

  return { ok: true, events: parseICal(text) };
}

/**
 * Pull one channel feed and apply it to `unitId`.
 *
 * Callers are responsible for authorisation — see assertUnitAccess (per-unit
 * routes) and assertCronAuth (sweeps). This function assumes the caller is
 * already allowed to write this unit's calendar.
 */
export async function syncChannelFeed(params: {
  unitId: string;
  platform: string;
  icalUrl: string;
}): Promise<SyncFeedResult> {
  const { unitId, platform, icalUrl } = params;

  const fetched = await fetchFeed(icalUrl);
  if (!fetched.ok) return fail(fetched.error, fetched.status);

  const events = fetched.events;
  const source = sourceForPlatform(platform);

  // Demo mode: no persistence — hand the parsed events back for the client to
  // reconcile into local state.
  if (!isDatabaseEnabled()) {
    return {
      ok: true,
      events,
      count: events.length,
      persisted: null,
      cancelled: null,
      cancellationScanned: false,
    };
  }

  const existing = await getBookingsForUnit(unitId);

  // ---- 3) Plan ----
  const plan = planFeedImport(existing, events, { unitId, source });

  // ---- 4) Persist ----
  const rows: ImportRow[] = plan.toImport.map((i) => ({
    unitId,
    externalUid: i.externalUid,
    guestName: `محجوز - ${platform || 'قناة'}`,
    source,
    checkIn: i.checkIn,
    checkOut: i.checkOut,
  }));
  // `dbSkipped` catches the case the planner cannot see: a row already holding
  // this (unitId, externalUid) under a DIFFERENT source, which the unique
  // index rejects with ON CONFLICT DO NOTHING.
  const { imported, skipped: dbSkipped } = await dbImportBookings(rows);

  let updated = 0;
  for (const u of plan.toUpdate) {
    const applied = await dbUpdateImportedBookingDates(
      u.bookingId,
      u.externalUid,
      u.checkIn,
      u.checkOut,
    ).catch(() => false);
    if (!applied) continue;
    updated += 1;
    console.log(
      `[CHANNEL-SYNC] date change booking=${u.bookingId} unit=${unitId} ` +
        `platform=${platform} uid=${u.externalUid} ` +
        `${u.previousCheckIn}->${u.previousCheckOut} => ${u.checkIn}->${u.checkOut}`,
    );
  }

  // ---- 5) Cancellations ----
  // Skipped for platforms sharing the 'manual' source, where the diff cannot
  // tell one channel's bookings from another's. See AMBIGUOUS_SOURCE_PLATFORMS.
  let cancelled: SyncCancelResult | null = null;
  const cancellationScanned = canDetectCancellations(platform);

  if (cancellationScanned) {
    const feedUids = new Set(events.map((e) => e.uid));
    const importedFromChannel: ImportedBooking[] = existing
      .filter((b) => b.source === source && b.externalUid)
      .map((b) => ({
        id: b.id,
        unitId: b.unitId,
        externalUid: b.externalUid!,
        source: b.source,
        status: b.status,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        guestName: b.guestName,
      }));

    const detected = detectCancellations(importedFromChannel, feedUids);
    if (detected.length > 0) {
      const r = await processCancellations(
        detected.map((c) => ({ bookingId: c.bookingId, reason: 'removed_from_feed' })),
      );
      cancelled = {
        processed: r.processed,
        tasksCancelled: r.tasksCancelled,
        unitIds: r.unitIds,
      };
    }
  }

  // ---- 6) Propagate outward ----
  // A stay pulled from Airbnb must also block Booking.com. processCancellations
  // already re-pushes the units it touched, so only push when we changed
  // something it did not.
  if (imported > 0 || updated > 0) {
    await pushUnitToAllChannels(unitId).catch(() => 0);
    await enqueueAvailabilitySync(unitId).catch(() => undefined);
  }

  return {
    ok: true,
    events,
    count: events.length,
    persisted: { imported, updated, skipped: plan.skipped.length + dbSkipped },
    cancelled,
    cancellationScanned,
  };
}
