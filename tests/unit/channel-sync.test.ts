// VIORA — Channel-sync audit suite.
//
// Covers the whole two-way sync pipeline end to end at the pure-logic level,
// the layer every platform shares:
//
//   export  →  generateUnitICal / generateICal   (what OTAs read from us)
//   import  →  parseICal / parseICalCalendar     (what we read from OTAs)
//   guard   →  checkBookingConflict              (never double-book)
//   diff    →  detectCancellations               (bi-directional cancel)
//   route   →  the reconcile loop used by /api/channels/sync (+ /sync/all)
//
// The route handlers themselves are thin HTTP wrappers around these functions,
// so the reconcile loop is replicated verbatim below (`simulateSyncReconcile`)
// to characterise the exact behaviour shipped in
// src/app/api/channels/sync/route.ts.

import { describe, it, expect } from 'vitest';
import {
  generateICal,
  generateUnitICal,
  parseICal,
  parseICalCalendar,
} from '@/lib/ical';
import {
  checkBookingConflict,
  getUnitBusyBookings,
  computeNights,
  rangesOverlap,
} from '@/lib/availability';
import {
  detectCancellations,
  planFeedImport,
  canDetectCancellations,
  sourceForPlatform,
  assertDistinctSources,
  ImportedBooking,
} from '@/lib/channels/reconcile';
import { isBlockedAddress, assertSafeFeedUrl } from '@/lib/channels/feed-url';
import { toDateStr } from '@/lib/repository';
import type { Booking, BookingSource } from '@/types';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const UNIT = 'unit-1';

function booking(p: Partial<Booking> & Pick<Booking, 'id' | 'checkIn' | 'checkOut'>): Booking {
  return {
    unitId: UNIT,
    propertyId: 'prop-1',
    ownerId: 'own-1',
    operatorId: 'op-1',
    guestName: 'ضيف',
    guestPhone: '',
    source: 'manual',
    status: 'confirmed',
    totalAmount: 0,
    commission: 0,
    createdAt: '2026-01-01',
    ...p,
  };
}

function imported(p: Partial<ImportedBooking> & Pick<ImportedBooking, 'id' | 'externalUid' | 'checkIn' | 'checkOut'>): ImportedBooking {
  return {
    unitId: UNIT,
    source: 'airbnb',
    status: 'confirmed',
    guestName: 'محجوز - airbnb',
    ...p,
  };
}

/** Minimal well-formed feed body for a set of [uid, start, end] triples. */
function feed(events: Array<[string, string, string]>, extra = ''): string {
  const body = events
    .map(
      ([uid, s, e]) =>
        `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${s.replace(/-/g, '')}\r\n` +
        `DTEND;VALUE=DATE:${e.replace(/-/g, '')}\r\nSUMMARY:Reserved\r\nEND:VEVENT`,
    )
    .join('\r\n');
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\n${extra}${body}\r\nEND:VCALENDAR\r\n`;
}

/**
 * Thin adapter over the real planner so the assertions below stay readable.
 * Both /api/channels/sync and /api/channels/sync/all now run this exact
 * function via lib/channels/sync-engine.ts.
 */
function plan(
  existing: Booking[],
  events: Array<{ uid: string; start: string; end: string }>,
  source: BookingSource = 'airbnb',
) {
  const p = planFeedImport(existing, events, { unitId: UNIT, source });
  return {
    toImport: p.toImport.map((i) => i.externalUid),
    toUpdate: p.toUpdate.map((u) => u.externalUid),
    skipped: p.skipped.map((s) => s.externalUid),
    raw: p,
  };
}

// ===========================================================================
// 1. EXPORT — the feed every OTA pulls from us
// ===========================================================================

describe('export feed (generateUnitICal)', () => {
  const bookings: Booking[] = [
    booking({ id: 'b1', checkIn: '2026-08-01', checkOut: '2026-08-05' }),
    booking({ id: 'b2', checkIn: '2026-08-10', checkOut: '2026-08-12', source: 'airbnb' }),
    booking({ id: 'b3', checkIn: '2026-09-01', checkOut: '2026-09-03', status: 'cancelled' }),
    booking({ id: 'b4', checkIn: '2026-09-05', checkOut: '2026-09-07', status: 'checked_out' }),
    booking({ id: 'b5', checkIn: '2026-09-09', checkOut: '2026-09-11', unitId: 'other-unit' }),
  ];

  it('emits a spec-shaped VCALENDAR with CRLF line endings', () => {
    const ics = generateUnitICal('وحدة 101', UNIT, bookings);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('CALSCALE:GREGORIAN');
    expect(ics.split('\n').every((l) => l === '' || l.endsWith('\r'))).toBe(true);
  });

  it('publishes only blocking bookings for the requested unit', () => {
    const ics = generateUnitICal('وحدة 101', UNIT, bookings);
    const uids = parseICal(ics).map((e) => e.uid);
    expect(uids).toEqual(['b1@viora', 'b2@viora']);
    // cancelled / checked_out / other-unit must never leak into the feed
    expect(ics).not.toContain('b3@viora');
    expect(ics).not.toContain('b4@viora');
    expect(ics).not.toContain('b5@viora');
  });

  it('uses exclusive DTEND so back-to-back stays do not appear to overlap', () => {
    const ics = generateUnitICal('u', UNIT, [
      booking({ id: 'a', checkIn: '2026-08-01', checkOut: '2026-08-05' }),
      booking({ id: 'b', checkIn: '2026-08-05', checkOut: '2026-08-08' }),
    ]);
    const evs = parseICal(ics);
    expect(evs[0].end).toBe('2026-08-05');
    expect(evs[1].start).toBe('2026-08-05');
    expect(rangesOverlap(evs[0].start, evs[0].end, evs[1].start, evs[1].end)).toBe(false);
  });

  it('embeds the nightly rate for price sync and reads it back', () => {
    const ics = generateUnitICal('u', UNIT, bookings, { ratePerNight: 450.6 });
    expect(ics).toContain('X-VIORA-RATE:451');
    expect(ics).toContain('X-VIORA-CURRENCY:SAR');
    expect(parseICalCalendar(ics).ratePerNight).toBe(451);
  });

  it('omits the rate property entirely when price sync is off', () => {
    const ics = generateUnitICal('u', UNIT, bookings);
    expect(ics).not.toContain('X-VIORA-RATE');
    expect(parseICalCalendar(ics).ratePerNight).toBeUndefined();
  });

  it('produces an empty but valid calendar for a unit with no stays', () => {
    const ics = generateUnitICal('فارغة', 'empty-unit', bookings);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(parseICal(ics)).toEqual([]);
  });
});

// ===========================================================================
// 2. IMPORT — parsing what the OTAs give us
// ===========================================================================

describe('feed parser (parseICal)', () => {
  it('accepts LF-only feeds (some channels do not send CRLF)', () => {
    const lf = feed([['u1', '2026-08-01', '2026-08-04']]).replace(/\r\n/g, '\n');
    expect(parseICal(lf)).toEqual([
      { uid: 'u1', start: '2026-08-01', end: '2026-08-04', summary: 'Reserved', price: undefined },
    ]);
  });

  it('accepts DATE-TIME values with a Z suffix (Booking.com style)', () => {
    const raw =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:bk-1\r\n' +
      'DTSTART:20260801T140000Z\r\nDTEND:20260804T110000Z\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(parseICal(raw)[0]).toMatchObject({ start: '2026-08-01', end: '2026-08-04' });
  });

  it('accepts TZID params on DTSTART/DTEND', () => {
    const raw =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:tz-1\r\n' +
      'DTSTART;TZID=Asia/Riyadh:20260801T150000\r\n' +
      'DTEND;TZID=Asia/Riyadh:20260803T120000\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(parseICal(raw)[0]).toMatchObject({ start: '2026-08-01', end: '2026-08-03' });
  });

  it('unfolds continuation lines', () => {
    const raw =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:fold-1\r\n' +
      'SUMMARY:Reserved by a guest with a very long descriptive summary line th\r\n at wraps\r\n' +
      'DTSTART;VALUE=DATE:20260801\r\nDTEND;VALUE=DATE:20260803\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(parseICal(raw)[0].summary).toContain('that wraps');
  });

  it('drops zero-length and inverted ranges rather than importing them', () => {
    const raw = feed([
      ['zero', '2026-08-01', '2026-08-01'],
      ['inverted', '2026-08-10', '2026-08-05'],
      ['good', '2026-08-20', '2026-08-22'],
    ]);
    expect(parseICal(raw).map((e) => e.uid)).toEqual(['good']);
  });

  it('synthesises a UID when the feed omits one', () => {
    const raw =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n' +
      'DTSTART;VALUE=DATE:20260801\r\nDTEND;VALUE=DATE:20260803\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(parseICal(raw)[0].uid).toBe('2026-08-01-2026-08-03');
  });

  it('ignores VEVENTs missing DTSTART or DTEND', () => {
    const raw =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:no-dates\r\nSUMMARY:x\r\nEND:VEVENT\r\n' +
      'BEGIN:VEVENT\r\nUID:ok\r\nDTSTART;VALUE=DATE:20260801\r\nDTEND;VALUE=DATE:20260803\r\n' +
      'END:VEVENT\r\nEND:VCALENDAR';
    expect(parseICal(raw).map((e) => e.uid)).toEqual(['ok']);
  });

  it('reads per-event prices in the formats channels emit', () => {
    const raw =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:p1\r\nDTSTART;VALUE=DATE:20260801\r\n' +
      'DTEND;VALUE=DATE:20260803\r\nX-PRICE:SAR 450.00\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(parseICal(raw)[0].price).toBe(450);
  });

  it('returns an empty list for junk input instead of throwing', () => {
    expect(parseICal('')).toEqual([]);
    expect(parseICal('<html>404 not found</html>')).toEqual([]);
    expect(parseICal('BEGIN:VCALENDAR\r\nEND:VCALENDAR')).toEqual([]);
  });

  it('round-trips our own export (VIORA unit ↔ VIORA unit sync)', () => {
    const src = [
      booking({ id: 'r1', checkIn: '2026-08-01', checkOut: '2026-08-05' }),
      booking({ id: 'r2', checkIn: '2026-08-05', checkOut: '2026-08-09' }),
    ];
    const parsed = parseICal(generateUnitICal('u', UNIT, src));
    expect(parsed.map((e) => [e.start, e.end])).toEqual([
      ['2026-08-01', '2026-08-05'],
      ['2026-08-05', '2026-08-09'],
    ]);
  });

  it('does NOT unescape RFC 5545 text escapes it emits on export', () => {
    // generateICal escapes , ; \ and \n in SUMMARY, but the parser never
    // reverses it — a guest name containing a comma survives the round trip
    // with a stray backslash. Dates are unaffected, so this is cosmetic.
    const ics = generateICal('cal', [
      { uid: 'e1', start: '2026-08-01', end: '2026-08-03', summary: 'Smith, John; VIP' },
    ]);
    expect(ics).toContain('SUMMARY:Smith\\, John\\; VIP');
    expect(parseICal(ics)[0].summary).toBe('Smith\\, John\\; VIP');
  });
});

// ===========================================================================
// 3. GUARD — the double-booking engine
// ===========================================================================

describe('availability guard (checkBookingConflict)', () => {
  const existing = [
    booking({ id: 'x1', checkIn: '2026-08-10', checkOut: '2026-08-15' }),
  ];

  it.each([
    ['identical', '2026-08-10', '2026-08-15', true],
    ['fully inside', '2026-08-11', '2026-08-13', true],
    ['straddling', '2026-08-08', '2026-08-20', true],
    ['overlapping the tail', '2026-08-14', '2026-08-18', true],
    ['overlapping the head', '2026-08-05', '2026-08-11', true],
    ['ends on check-in (back-to-back)', '2026-08-05', '2026-08-10', false],
    ['starts on check-out (back-to-back)', '2026-08-15', '2026-08-18', false],
    ['entirely before', '2026-07-01', '2026-07-05', false],
    ['entirely after', '2026-09-01', '2026-09-05', false],
  ])('%s → conflict=%s', (_label, checkIn, checkOut, expected) => {
    expect(
      checkBookingConflict(existing, { unitId: UNIT, checkIn, checkOut }).hasConflict,
    ).toBe(expected);
  });

  it('does not block on cancelled or checked-out stays', () => {
    const freed = [
      booking({ id: 'c1', checkIn: '2026-08-10', checkOut: '2026-08-15', status: 'cancelled' }),
      booking({ id: 'c2', checkIn: '2026-08-10', checkOut: '2026-08-15', status: 'checked_out' }),
    ];
    expect(
      checkBookingConflict(freed, { unitId: UNIT, checkIn: '2026-08-11', checkOut: '2026-08-14' })
        .hasConflict,
    ).toBe(false);
  });

  it('scopes conflicts to a single unit', () => {
    expect(
      checkBookingConflict(existing, {
        unitId: 'unit-2',
        checkIn: '2026-08-11',
        checkOut: '2026-08-14',
      }).hasConflict,
    ).toBe(false);
  });

  it('ignores the booking being edited', () => {
    expect(
      checkBookingConflict(existing, {
        unitId: UNIT,
        checkIn: '2026-08-10',
        checkOut: '2026-08-16',
        ignoreBookingId: 'x1',
      }).hasConflict,
    ).toBe(false);
  });

  it('rejects malformed / inverted ranges with a reason', () => {
    const r = checkBookingConflict([], { unitId: UNIT, checkIn: '2026-08-15', checkOut: '2026-08-10' });
    expect(r.hasConflict).toBe(true);
    expect(r.reason).not.toBe('');
  });

  it('is timezone-independent across a DST boundary', () => {
    // UTC-midnight anchoring: nights count must not drift by ±1.
    expect(computeNights('2026-03-27', '2026-03-30')).toBe(3);
    expect(computeNights('2026-10-24', '2026-10-27')).toBe(3);
    expect(computeNights('2026-08-01', '2026-08-01')).toBe(0);
  });

  it('sorts the exported busy list by check-in', () => {
    const busy = getUnitBusyBookings(
      [
        booking({ id: 'late', checkIn: '2026-09-01', checkOut: '2026-09-03' }),
        booking({ id: 'early', checkIn: '2026-08-01', checkOut: '2026-08-03' }),
      ],
      UNIT,
    );
    expect(busy.map((b) => b.id)).toEqual(['early', 'late']);
  });
});

// ===========================================================================
// 4. DIFF — bi-directional cancellation detection
// ===========================================================================

describe('cancellation diff (detectCancellations)', () => {
  const NOW = Date.parse('2026-08-01T00:00:00Z');

  it('flags a future UID that vanished from the feed', () => {
    const out = detectCancellations(
      [imported({ id: 'b1', externalUid: 'u1', checkIn: '2026-09-01', checkOut: '2026-09-05' })],
      [],
      { today: NOW },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ bookingId: 'b1', reason: 'removed_from_feed' });
  });

  it('leaves UIDs still present in the feed alone', () => {
    expect(
      detectCancellations(
        [imported({ id: 'b1', externalUid: 'u1', checkIn: '2026-09-01', checkOut: '2026-09-05' })],
        ['u1'],
        { today: NOW },
      ),
    ).toEqual([]);
  });

  it('does not resurrect already-cancelled bookings', () => {
    expect(
      detectCancellations(
        [imported({ id: 'b1', externalUid: 'u1', checkIn: '2026-09-01', checkOut: '2026-09-05', status: 'cancelled' })],
        [],
        { today: NOW },
      ),
    ).toEqual([]);
  });

  it('ignores past stays that naturally roll off a windowed feed', () => {
    expect(
      detectCancellations(
        [imported({ id: 'old', externalUid: 'u-old', checkIn: '2026-07-01', checkOut: '2026-07-05' })],
        [],
        { today: NOW },
      ),
    ).toEqual([]);
  });

  it('treats a stay ending exactly today as past (not a cancellation)', () => {
    expect(
      detectCancellations(
        [imported({ id: 'edge', externalUid: 'u-edge', checkIn: '2026-07-28', checkOut: '2026-08-01' })],
        [],
        { today: NOW },
      ),
    ).toEqual([]);
  });

  it('still flags an in-progress stay whose UID disappeared', () => {
    expect(
      detectCancellations(
        [imported({ id: 'live', externalUid: 'u-live', checkIn: '2026-07-30', checkOut: '2026-08-03' })],
        [],
        { today: NOW },
      ),
    ).toHaveLength(1);
  });

  it('never touches manual bookings (no externalUid)', () => {
    expect(
      detectCancellations(
        [imported({ id: 'm1', externalUid: '', source: 'manual', checkIn: '2026-09-01', checkOut: '2026-09-05' })],
        [],
        { today: NOW },
      ),
    ).toEqual([]);
  });

  it('handles an empty feed and an empty booking set', () => {
    expect(detectCancellations([], [], { today: NOW })).toEqual([]);
  });

  // --- Cross-platform UID collision -------------------------------------
  //
  // The diff decides "which bookings belong to this feed" by matching
  // `source`. `vrbo` and `other` both used to collapse onto `manual`, so on a
  // unit carrying both links each feed reported the other's bookings as
  // cancelled — releasing paid nights and standing down the cleaning crew.
  // Migration 20260724090000 gave every platform its own source.
  it('gives every channel platform its own booking source', () => {
    expect(sourceForPlatform('airbnb')).toBe('airbnb');
    expect(sourceForPlatform('booking_com')).toBe('booking_com');
    expect(sourceForPlatform('agoda')).toBe('agoda');
    expect(sourceForPlatform('expedia')).toBe('expedia');
    expect(sourceForPlatform('almosafer')).toBe('almosafer');
    expect(sourceForPlatform('vrbo')).toBe('vrbo');
    expect(sourceForPlatform('other')).toBe('other');
  });

  // THE load-bearing invariant. If a future platform is added without its own
  // BookingSource, this fails here rather than by cancelling real bookings.
  it('never lets two platforms share one source', () => {
    expect(assertDistinctSources()).toEqual([]);
  });

  it('enables cancellation detection for every known platform', () => {
    for (const p of ['airbnb', 'booking_com', 'agoda', 'expedia', 'almosafer', 'vrbo', 'other']) {
      expect(canDetectCancellations(p)).toBe(true);
    }
  });

  it('still refuses to diff an unknown platform', () => {
    // Unknown platforms fall back to `manual`, shared with genuine manual
    // bookings — diffing there would cancel a hand-entered reservation.
    expect(sourceForPlatform('some-new-ota')).toBe('manual');
    expect(canDetectCancellations('some-new-ota')).toBe(false);
  });

  it('keeps vrbo and other cancellations independent of each other', () => {
    const fromVrbo = imported({
      id: 'v1', externalUid: 'vrbo-123', source: 'vrbo',
      checkIn: '2026-09-01', checkOut: '2026-09-05',
    });
    const fromOther = imported({
      id: 'o1', externalUid: 'other-999', source: 'other',
      checkIn: '2026-09-10', checkOut: '2026-09-14',
    });

    // Syncing the vrbo link: the engine scopes the pool to source==='vrbo'
    // first, so the `other` booking is never even a candidate.
    const vrboPool = [fromVrbo, fromOther].filter((b) => b.source === 'vrbo');
    expect(detectCancellations(vrboPool, ['vrbo-123'], { today: NOW })).toEqual([]);

    // And a genuine vrbo cancellation is still caught.
    expect(detectCancellations(vrboPool, [], { today: NOW })).toHaveLength(1);
  });
});

// ===========================================================================
// 5. ROUTE — the reconcile loop as actually shipped
// ===========================================================================

describe('feed import planner (planFeedImport)', () => {
  /** A stay this channel already owns on the unit. */
  const owned = (uid: string, checkIn: string, checkOut: string) =>
    booking({ id: `ext-airbnb-${uid}`, source: 'airbnb', externalUid: uid, checkIn, checkOut });

  it('imports every non-conflicting event on a first sync', () => {
    const p = plan([], [
      { uid: 'a', start: '2026-08-01', end: '2026-08-05' },
      { uid: 'b', start: '2026-08-10', end: '2026-08-12' },
    ]);
    expect(p.toImport).toEqual(['a', 'b']);
    expect(p.toUpdate).toEqual([]);
    expect(p.skipped).toEqual([]);
  });

  it('protects a manual VIORA booking from an overlapping channel event', () => {
    const p = plan(
      [booking({ id: 'manual-1', checkIn: '2026-08-03', checkOut: '2026-08-07' })],
      [{ uid: 'a', start: '2026-08-01', end: '2026-08-05' }],
    );
    expect(p.toImport).toEqual([]);
    expect(p.skipped).toEqual(['a']);
    expect(p.raw.skipped[0].reason).not.toBe('');
  });

  it('de-duplicates events that overlap each other inside one feed', () => {
    const p = plan([], [
      { uid: 'a', start: '2026-08-01', end: '2026-08-05' },
      { uid: 'b', start: '2026-08-03', end: '2026-08-08' },
    ]);
    expect(p.toImport).toEqual(['a']);
    expect(p.skipped).toEqual(['b']);
  });

  it('allows back-to-back events from the same feed', () => {
    const p = plan([], [
      { uid: 'a', start: '2026-08-01', end: '2026-08-05' },
      { uid: 'b', start: '2026-08-05', end: '2026-08-09' },
    ]);
    expect(p.toImport).toEqual(['a', 'b']);
  });

  it('is a no-op when the feed is unchanged (idempotent re-sync)', () => {
    const p = plan(
      [owned('a', '2026-08-01', '2026-08-05')],
      [{ uid: 'a', start: '2026-08-01', end: '2026-08-05' }],
    );
    expect(p).toMatchObject({ toImport: [], toUpdate: [], skipped: [] });
  });

  // --- REGRESSION GUARD: date change on an existing UID -------------------
  //
  // The old loop conflict-checked each event against ALL existing bookings —
  // including the row previously imported under the SAME externalUid — so an
  // extended stay collided with itself, was skipped, and the change never
  // landed. `ignoreBookingId` now excludes self, matching what the webhook
  // path (inbound.ts) always did.
  it('applies an extension on an existing UID as an update', () => {
    const p = plan(
      [owned('a', '2026-08-01', '2026-08-05')],
      [{ uid: 'a', start: '2026-08-01', end: '2026-08-07' }],
    );
    expect(p.toUpdate).toEqual(['a']);
    expect(p.toImport).toEqual([]);
    expect(p.skipped).toEqual([]);
    expect(p.raw.toUpdate[0]).toMatchObject({
      bookingId: 'ext-airbnb-a',
      previousCheckIn: '2026-08-01',
      previousCheckOut: '2026-08-05',
      checkIn: '2026-08-01',
      checkOut: '2026-08-07',
    });
  });

  it('applies a stay that moved to overlapping dates', () => {
    const p = plan(
      [owned('a', '2026-08-01', '2026-08-05')],
      [{ uid: 'a', start: '2026-08-04', end: '2026-08-09' }],
    );
    expect(p.toUpdate).toEqual(['a']);
  });

  it('applies a stay that moved somewhere entirely different', () => {
    const p = plan(
      [owned('a', '2026-08-01', '2026-08-05')],
      [{ uid: 'a', start: '2026-09-20', end: '2026-09-25' }],
    );
    expect(p.toUpdate).toEqual(['a']);
  });

  it('shortens a stay', () => {
    const p = plan(
      [owned('a', '2026-08-01', '2026-08-10')],
      [{ uid: 'a', start: '2026-08-01', end: '2026-08-04' }],
    );
    expect(p.raw.toUpdate[0].checkOut).toBe('2026-08-04');
  });

  it('still refuses a date change that would collide with ANOTHER stay', () => {
    const p = plan(
      [
        owned('a', '2026-08-01', '2026-08-05'),
        booking({ id: 'manual-1', checkIn: '2026-08-06', checkOut: '2026-08-10' }),
      ],
      // Extending 'a' through the 8th would eat into the manual booking.
      [{ uid: 'a', start: '2026-08-01', end: '2026-08-08' }],
    );
    expect(p.toUpdate).toEqual([]);
    expect(p.skipped).toEqual(['a']);
  });

  it('frees the vacated nights for a later event in the same feed', () => {
    // 'a' moves out of August, letting the new booking 'b' take its old slot.
    const p = plan(
      [owned('a', '2026-08-01', '2026-08-05')],
      [
        { uid: 'a', start: '2026-09-01', end: '2026-09-05' },
        { uid: 'b', start: '2026-08-01', end: '2026-08-05' },
      ],
    );
    expect(p.toUpdate).toEqual(['a']);
    expect(p.toImport).toEqual(['b']);
    expect(p.skipped).toEqual([]);
  });

  it('does not treat another channel\'s booking as its own', () => {
    // Same UID string, different source — must import, not update.
    const foreign = booking({
      id: 'ext-agoda-a', source: 'agoda', externalUid: 'a',
      checkIn: '2026-09-01', checkOut: '2026-09-05',
    });
    const p = plan([foreign], [{ uid: 'a', start: '2026-08-01', end: '2026-08-05' }]);
    expect(p.toImport).toEqual(['a']);
    expect(p.toUpdate).toEqual([]);
  });

  it('never rewrites a manual booking', () => {
    const manual = booking({ id: 'm1', checkIn: '2026-08-01', checkOut: '2026-08-05' });
    const p = plan([manual], [{ uid: 'm1', start: '2026-08-01', end: '2026-08-09' }]);
    expect(p.toUpdate).toEqual([]);
    expect(p.skipped).toEqual(['m1']);
  });

  it('handles an empty feed without touching anything', () => {
    const p = plan([owned('a', '2026-08-01', '2026-08-05')], []);
    expect(p).toMatchObject({ toImport: [], toUpdate: [], skipped: [] });
  });
});

// ===========================================================================
// 5a. DATE DECODING — the pg driver's local-time materialisation
// ===========================================================================

describe('booking date decoding (toDateStr)', () => {
  // REGRESSION GUARD. checkIn/checkOut are `timestamp without time zone`, and
  // node-postgres materialises them in the process's LOCAL zone. The mapper
  // used `.toISOString()`, which re-reads that Date in UTC — so on any machine
  // east of UTC every booking came back one day EARLIER than stored, silently
  // corrupting conflict checks, the iCal export and the nights count.
  //
  // Verified against the real database on 2026-07-24: stored 2031-01-11,
  // read back 2031-01-10 on a UTC+3 host.
  it('recovers the stored wall-clock date, not the UTC instant', () => {
    // What pg hands us for a stored `2031-01-11 00:00:00`: a Date whose LOCAL
    // reading is midnight on the 11th, whatever the host zone.
    const fromPg = new Date(2031, 0, 11, 0, 0, 0);
    expect(toDateStr(fromPg)).toBe('2031-01-11');
    // The old implementation returned the previous day east of UTC.
    if (fromPg.getTimezoneOffset() < 0) {
      expect(fromPg.toISOString().slice(0, 10)).toBe('2031-01-10');
    }
  });

  it('is stable across a whole year of dates in the host zone', () => {
    for (let month = 0; month < 12; month++) {
      const d = new Date(2031, month, 1, 0, 0, 0);
      const expected = `2031-${String(month + 1).padStart(2, '0')}-01`;
      expect(toDateStr(d)).toBe(expected);
    }
  });

  it('pads single-digit months and days', () => {
    expect(toDateStr(new Date(2026, 0, 5, 0, 0, 0))).toBe('2026-01-05');
    expect(toDateStr(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31');
  });

  it('passes plain strings through untouched', () => {
    expect(toDateStr('2026-08-01')).toBe('2026-08-01');
    expect(toDateStr('2026-08-01 00:00:00')).toBe('2026-08-01');
    expect(toDateStr('2026-08-01T14:00:00.000Z')).toBe('2026-08-01');
  });

  it('feeds the conflict engine dates that match what was stored', () => {
    // End-to-end shape: a row decoded by the mapper must conflict-check
    // against the same nights the channel actually booked.
    const decoded = {
      checkIn: toDateStr(new Date(2031, 0, 5, 0, 0, 0)),
      checkOut: toDateStr(new Date(2031, 0, 11, 0, 0, 0)),
    };
    const existing = [booking({ id: 'b1', ...decoded })];
    // The night of the 10th is occupied — a same-night request must clash.
    expect(
      checkBookingConflict(existing, {
        unitId: UNIT, checkIn: '2031-01-10', checkOut: '2031-01-12',
      }).hasConflict,
    ).toBe(true);
    // Check-out day is free for a new check-in (back-to-back).
    expect(
      checkBookingConflict(existing, {
        unitId: UNIT, checkIn: '2031-01-11', checkOut: '2031-01-13',
      }).hasConflict,
    ).toBe(false);
  });
});

// ===========================================================================
// 5b. SSRF GUARD — the feed URL is caller-supplied
// ===========================================================================

describe('feed URL guard (SSRF)', () => {
  it.each([
    ['127.0.0.1', true],
    ['127.15.2.9', true],
    ['0.0.0.0', true],
    ['10.0.0.5', true],
    ['172.16.4.1', true],
    ['172.31.255.254', true],
    ['192.168.1.1', true],
    ['169.254.169.254', true], // cloud metadata
    ['100.64.0.1', true], // CGNAT
    ['224.0.0.1', true], // multicast
    ['255.255.255.255', true],
    ['172.32.0.1', false], // just outside RFC 1918
    ['8.8.8.8', false],
    ['52.94.236.248', false],
  ])('IPv4 %s blocked=%s', (ip, blocked) => {
    expect(isBlockedAddress(ip)).toBe(blocked);
  });

  it.each([
    ['::1', true],
    ['::', true],
    ['fc00::1', true], // unique-local
    ['fd12:3456::1', true],
    ['fe80::1', true], // link-local
    ['ff02::1', true], // multicast
    ['::ffff:127.0.0.1', true], // IPv4-mapped loopback
    ['::ffff:10.0.0.1', true], // IPv4-mapped private
    ['2606:4700:4700::1111', false],
  ])('IPv6 %s blocked=%s', (ip, blocked) => {
    expect(isBlockedAddress(ip)).toBe(blocked);
  });

  it('fails closed on anything that is not an IP', () => {
    expect(isBlockedAddress('not-an-ip')).toBe(true);
    expect(isBlockedAddress('')).toBe(true);
  });

  it.each([
    ['file:///etc/passwd', 'scheme'],
    ['gopher://evil.test/', 'scheme'],
    ['ftp://example.com/cal.ics', 'scheme'],
    ['not a url at all', 'malformed'],
    ['https://user:pass@example.com/c.ics', 'credentials'],
    ['http://127.0.0.1/cal.ics', 'loopback literal'],
    ['http://169.254.169.254/latest/meta-data/', 'metadata literal'],
    ['http://[::1]/cal.ics', 'ipv6 loopback literal'],
    ['http://localhost:3000/cal.ics', 'localhost'],
    ['http://db.internal/cal.ics', 'internal tld'],
    ['http://example.com:22/cal.ics', 'non-web port'],
    ['http://example.com:6379/cal.ics', 'non-web port'],
  ])('rejects %s (%s)', async (url) => {
    const r = await assertSafeFeedUrl(url);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  // A public IP literal takes the no-DNS branch, so this stays deterministic
  // offline. The DNS branch is exercised by the rejection cases above, which
  // resolve before they can reach the network.
  it('accepts a public destination', async () => {
    const r = await assertSafeFeedUrl('https://8.8.8.8/calendar/ical/12345.ics');
    expect(r.ok).toBe(true);
    expect(r.url?.protocol).toBe('https:');
    expect(r.error).toBeUndefined();
  });

  it('honours the local-development escape hatch', async () => {
    const prev = process.env.CHANNEL_ALLOW_PRIVATE_FEEDS;
    process.env.CHANNEL_ALLOW_PRIVATE_FEEDS = 'true';
    try {
      expect((await assertSafeFeedUrl('http://localhost:8080/cal.ics')).ok).toBe(true);
      // Scheme and credential rules still apply even with the hatch open.
      expect((await assertSafeFeedUrl('file:///etc/passwd')).ok).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.CHANNEL_ALLOW_PRIVATE_FEEDS;
      else process.env.CHANNEL_ALLOW_PRIVATE_FEEDS = prev;
    }
  });
});

// ===========================================================================
// 6. FULL LOOP — VIORA → feed → VIORA
// ===========================================================================

describe('two-way sync integration', () => {
  it('a stay booked in VIORA blocks the same nights on the pulling side', () => {
    // VIORA side publishes.
    const vioraBookings = [
      booking({ id: 'v1', checkIn: '2026-08-10', checkOut: '2026-08-14' }),
    ];
    const ics = generateUnitICal('وحدة', UNIT, vioraBookings);

    // Partner side pulls and reconciles into an empty calendar.
    const partnerEvents = parseICal(ics);
    expect(plan([], partnerEvents).toImport).toEqual(['v1@viora']);

    // A partner attempt to book overlapping nights is now refused.
    const partnerCalendar = partnerEvents.map((e) =>
      booking({ id: e.uid, source: 'airbnb', externalUid: e.uid, checkIn: e.start, checkOut: e.end }),
    );
    expect(
      checkBookingConflict(partnerCalendar, {
        unitId: UNIT,
        checkIn: '2026-08-12',
        checkOut: '2026-08-16',
      }).hasConflict,
    ).toBe(true);
  });

  it('cancelling in VIORA removes the stay from the feed and frees the nights', () => {
    const active = [booking({ id: 'v1', checkIn: '2026-08-10', checkOut: '2026-08-14' })];
    expect(parseICal(generateUnitICal('u', UNIT, active))).toHaveLength(1);

    const cancelled = [{ ...active[0], status: 'cancelled' as const }];
    const afterUids = parseICal(generateUnitICal('u', UNIT, cancelled)).map((e) => e.uid);
    expect(afterUids).toEqual([]);

    // The partner's next diff sees the UID gone → cancellation detected.
    const detected = detectCancellations(
      [imported({ id: 'p1', externalUid: 'v1@viora', checkIn: '2026-08-10', checkOut: '2026-08-14' })],
      afterUids,
      { today: Date.parse('2026-08-01T00:00:00Z') },
    );
    expect(detected).toHaveLength(1);
  });

  it('survives a full generate → parse → reconcile → regenerate cycle unchanged', () => {
    const original = [
      booking({ id: 'a', checkIn: '2026-08-01', checkOut: '2026-08-05' }),
      booking({ id: 'b', checkIn: '2026-08-05', checkOut: '2026-08-09' }),
      booking({ id: 'c', checkIn: '2026-08-20', checkOut: '2026-08-22' }),
    ];
    const parsed = parseICal(generateUnitICal('u', UNIT, original));
    const mirrored = parsed.map((e) =>
      booking({ id: e.uid, source: 'airbnb', externalUid: e.uid, checkIn: e.start, checkOut: e.end }),
    );
    const reparsed = parseICal(generateUnitICal('u', UNIT, mirrored));
    expect(reparsed.map((e) => [e.start, e.end])).toEqual(
      parsed.map((e) => [e.start, e.end]),
    );
  });
});
