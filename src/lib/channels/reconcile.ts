// VIORA — Channel reconciliation (pure).
//
// The inbound iCal sync tells us which external UIDs are CURRENTLY busy on a
// channel. To detect *cancellations* we diff that live set against the
// bookings VIORA already imported from the same channel: any imported booking
// whose UID is no longer present in the feed — and which hasn't already been
// cancelled — was cancelled upstream and must be processed.
//
// This module is deliberately pure (no DB, no fetch) so the diff logic is
// unit-tested in isolation; the event-driven engine (cancellation-engine.ts)
// wires it to the database and side-effects.

import type { Booking, BookingSource, ChannelPlatform } from '@/types';
import { checkBookingConflict } from '@/lib/availability';

/**
 * Map an external channel platform to VIORA's internal booking source.
 * Single source of truth — both /api/channels/sync and /api/channels/sync/all
 * previously kept their own copy of this table.
 */
/**
 * INVARIANT: every ChannelPlatform maps to a DISTINCT BookingSource.
 *
 * The cancellation diff decides "which bookings belong to this feed" by
 * matching `source`, so two platforms sharing one source would each read the
 * other's bookings as missing and cancel them. `vrbo` and `other` used to
 * collapse onto `manual` for exactly that reason; migration
 * 20260724090000_booking_source_vrbo_and_other gave them their own members.
 *
 * Adding a ChannelPlatform means adding a BookingSource. `assertDistinctSources`
 * below is the executable form of this rule.
 */
export const PLATFORM_TO_SOURCE: Record<ChannelPlatform, BookingSource> = {
  airbnb: 'airbnb',
  booking_com: 'booking_com',
  agoda: 'agoda',
  expedia: 'expedia',
  almosafer: 'almosafer',
  vrbo: 'vrbo',
  other: 'other',
};

export function sourceForPlatform(platform: string): BookingSource {
  return PLATFORM_TO_SOURCE[platform as ChannelPlatform] ?? 'manual';
}

/**
 * Every platform must own a distinct source, or a cancellation sweep on one
 * channel will cancel another channel's bookings. Returns the offending
 * sources — empty means the invariant holds. Asserted in the test suite.
 */
export function assertDistinctSources(): BookingSource[] {
  const seen = new Map<BookingSource, number>();
  for (const source of Object.values(PLATFORM_TO_SOURCE)) {
    seen.set(source, (seen.get(source) ?? 0) + 1);
  }
  return [...seen.entries()].filter(([, n]) => n > 1).map(([s]) => s);
}

/**
 * Can a feed for this platform be safely diffed for cancellations?
 *
 * True for every known platform now that each owns a source. An UNKNOWN
 * platform still falls back to `manual` (shared with genuine manual bookings),
 * so it stays excluded — failing to auto-cancel leaves a stale row, while
 * falsely cancelling loses revenue and dispatches a crew.
 */
export function canDetectCancellations(platform: string): boolean {
  return Object.prototype.hasOwnProperty.call(PLATFORM_TO_SOURCE, platform);
}

/** A booking currently known to VIORA that originated from a channel feed. */
export interface ImportedBooking {
  id: string;
  unitId: string;
  externalUid: string;
  source: BookingSource;
  status: Booking['status'];
  checkIn: string;
  checkOut: string;
  guestName: string;
}

/** A cancellation detected by diffing a feed against imported bookings. */
export interface DetectedCancellation {
  bookingId: string;
  unitId: string;
  externalUid: string;
  source: BookingSource;
  checkIn: string;
  checkOut: string;
  guestName: string;
  reason: string;
}

/**
 * Diff the set of UIDs still present in a channel's feed against the bookings
 * VIORA imported from that channel for a unit. Returns the bookings that have
 * disappeared (i.e. were cancelled upstream).
 *
 * @param imported   VIORA bookings imported from this channel for the unit.
 * @param feedUids   The UIDs still present in the freshly-fetched feed.
 * @param opts.onlyFuture  When true (default) only flag bookings whose stay
 *                         has not already ended — a past stay dropping out of
 *                         the feed is normal housekeeping, not a cancellation.
 * @param opts.today ms epoch treated as "now" (for deterministic tests).
 */
export function detectCancellations(
  imported: ImportedBooking[],
  feedUids: Iterable<string>,
  opts: { onlyFuture?: boolean; today?: number } = {},
): DetectedCancellation[] {
  const onlyFuture = opts.onlyFuture ?? true;
  const now = opts.today ?? Date.now();
  const present = new Set<string>();
  for (const u of feedUids) present.add(u);

  const out: DetectedCancellation[] = [];
  for (const b of imported) {
    if (!b.externalUid) continue; // manual booking — never touched by sync.
    if (b.status === 'cancelled') continue; // already handled.
    if (present.has(b.externalUid)) continue; // still live in the feed.

    if (onlyFuture) {
      // checkOut is exclusive (YYYY-MM-DD). A stay that already ended is not a
      // cancellation worth acting on.
      const end = Date.parse(b.checkOut + 'T00:00:00Z');
      if (!Number.isNaN(end) && end <= now) continue;
    }

    out.push({
      bookingId: b.id,
      unitId: b.unitId,
      externalUid: b.externalUid,
      source: b.source,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      guestName: b.guestName,
      reason: 'removed_from_feed',
    });
  }
  return out;
}

// ===========================================================================
// Feed import planner
// ===========================================================================

/** One event from a freshly-fetched channel feed. */
export interface FeedEvent {
  uid: string;
  start: string;
  end: string;
}

/** A new booking to insert. */
export interface PlannedImport {
  externalUid: string;
  checkIn: string;
  checkOut: string;
}

/** An existing imported booking whose dates moved upstream. */
export interface PlannedUpdate {
  bookingId: string;
  externalUid: string;
  checkIn: string;
  checkOut: string;
  /** Dates currently stored, for the audit log. */
  previousCheckIn: string;
  previousCheckOut: string;
}

/** An event that could not be applied because it clashes with another stay. */
export interface PlannedSkip {
  externalUid: string;
  checkIn: string;
  checkOut: string;
  reason: string;
}

export interface ImportPlan {
  toImport: PlannedImport[];
  toUpdate: PlannedUpdate[];
  skipped: PlannedSkip[];
}

/** A placeholder Booking standing in for a not-yet-inserted feed event. */
function syntheticBooking(
  unitId: string,
  source: BookingSource,
  ev: FeedEvent,
): Booking {
  return {
    id: `ext-${source}-${ev.uid}`,
    unitId,
    propertyId: '',
    ownerId: '',
    operatorId: '',
    guestName: `محجوز - ${source}`,
    guestPhone: '',
    source,
    status: 'confirmed',
    checkIn: ev.start,
    checkOut: ev.end,
    externalUid: ev.uid,
    totalAmount: 0,
    commission: 0,
    createdAt: new Date().toISOString().slice(0, 10),
  };
}

/** Index the bookings a given channel already owns on this unit, by UID. */
function indexOwnedByUid(
  existing: Booking[],
  source: BookingSource,
): Map<string, Booking> {
  const out = new Map<string, Booking>();
  for (const b of existing) {
    if (b.source === source && b.externalUid) out.set(b.externalUid, b);
  }
  return out;
}

/**
 * Decide what a freshly-fetched feed means for a unit's calendar.
 *
 * The critical rule — and the bug this replaces — is that an event must be
 * conflict-checked against every OTHER stay but NOT against the booking
 * previously imported under its own externalUid. Without that exclusion a
 * guest extending or moving their stay produces an event that collides with
 * its own stale row, gets skipped, and the change never lands: the calendar
 * silently keeps the old dates forever. (The real-time webhook path already
 * did this correctly via `existingSame` in inbound.ts; the iCal path did not.)
 *
 * Pure: no DB, no fetch. The caller applies the plan.
 */
export function planFeedImport(
  existing: Booking[],
  events: FeedEvent[],
  params: { unitId: string; source: BookingSource },
): ImportPlan {
  const { unitId, source } = params;
  const ownedByUid = indexOwnedByUid(existing, source);
  const working = [...existing];
  const plan: ImportPlan = { toImport: [], toUpdate: [], skipped: [] };

  for (const ev of events) {
    const mine = ownedByUid.get(ev.uid);

    // Unchanged: nothing to do, and it stays in `working` as a blocker.
    if (mine && mine.checkIn === ev.start && mine.checkOut === ev.end) continue;

    const conflict = checkBookingConflict(working, {
      unitId,
      checkIn: ev.start,
      checkOut: ev.end,
      // Exclude self so a moved/extended stay is compared against everything
      // except the row it is about to replace.
      ignoreBookingId: mine?.id,
    });

    if (conflict.hasConflict) {
      plan.skipped.push({
        externalUid: ev.uid,
        checkIn: ev.start,
        checkOut: ev.end,
        reason: conflict.reason || 'تعارض في التواريخ',
      });
      continue;
    }

    if (mine) {
      plan.toUpdate.push({
        bookingId: mine.id,
        externalUid: ev.uid,
        checkIn: ev.start,
        checkOut: ev.end,
        previousCheckIn: mine.checkIn,
        previousCheckOut: mine.checkOut,
      });
      // Reflect the new dates in `working` so later events in the same feed
      // are checked against where this stay actually moved to.
      const idx = working.findIndex((b) => b.id === mine.id);
      if (idx !== -1) {
        working[idx] = { ...working[idx], checkIn: ev.start, checkOut: ev.end };
      }
      continue;
    }

    plan.toImport.push({ externalUid: ev.uid, checkIn: ev.start, checkOut: ev.end });
    working.push(syntheticBooking(unitId, source, ev));
  }

  return plan;
}

/** Re-exported for callers that type their platform argument. */
export type { ChannelPlatform };
