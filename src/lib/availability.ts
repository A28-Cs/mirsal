// VIORA — Availability & date-conflict engine
// Pure, framework-agnostic logic shared by the booking form, the iCal
// importer and the channel-sync API. This is the single source of truth for
// "is this unit free for these dates?" so manual bookings and imported
// channel bookings can never double-book the same nights.

import { Booking, BookingStatus } from '@/types';

/** Booking statuses that actually occupy the calendar (block other bookings). */
export const BLOCKING_STATUSES: BookingStatus[] = ['confirmed', 'checked_in'];

/** Parse a YYYY-MM-DD (or ISO) string into a UTC-midnight timestamp (ms). */
export function toDay(date: string): number {
  // Take only the date part to avoid timezone drift, then anchor at UTC midnight.
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/** One day in milliseconds. */
export const DAY_MS = 86_400_000;

/**
 * Today's date anchored at UTC midnight (ms) — the single source of truth for
 * "now" across the calendars. Uses the real system date so "today" always
 * tracks reality (no hard-coded dates).
 */
export function todayMs(): number {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Format a UTC-midnight ms back into a YYYY-MM-DD string. */
export function msToDateStr(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Do two date ranges overlap?
 * Hotel/short-stay convention: a stay occupies the nights [checkIn, checkOut),
 * i.e. the check-out day is free for a new check-in (back-to-back stays allowed).
 * Two ranges overlap iff aStart < bEnd AND bStart < aEnd.
 */
export function rangesOverlap(
  aCheckIn: string,
  aCheckOut: string,
  bCheckIn: string,
  bCheckOut: string,
): boolean {
  const aStart = toDay(aCheckIn);
  const aEnd = toDay(aCheckOut);
  const bStart = toDay(bCheckIn);
  const bEnd = toDay(bCheckOut);
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Number of nights between check-in and check-out (whole days). Uses the same
 * UTC-midnight anchoring as the conflict engine so it never drifts by timezone.
 * Returns 0 for missing/invalid ranges and clamps positive ranges to a minimum
 * of 1 night (a valid stay always covers at least one night).
 */
export function computeNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const ci = toDay(checkIn);
  const co = toDay(checkOut);
  if (Number.isNaN(ci) || Number.isNaN(co)) return 0;
  const nights = Math.round((co - ci) / DAY_MS);
  return nights > 0 ? nights : 0;
}

export interface ConflictInput {
  unitId: string;
  checkIn: string;
  checkOut: string;
  /** When editing an existing booking, ignore itself. */
  ignoreBookingId?: string;
}

export interface ConflictResult {
  hasConflict: boolean;
  /** The existing bookings that clash with the requested dates. */
  conflicts: Booking[];
  /** A human-readable Arabic reason (empty when no conflict). */
  reason: string;
}

/** Validate that check-in/out are present, well-formed and in the right order. */
export function validateDates(checkIn: string, checkOut: string): string | null {
  if (!checkIn || !checkOut) return 'يجب تحديد تاريخ الدخول والخروج';
  const ci = toDay(checkIn);
  const co = toDay(checkOut);
  if (Number.isNaN(ci) || Number.isNaN(co)) return 'تواريخ غير صالحة';
  if (co <= ci) return 'تاريخ الخروج يجب أن يكون بعد تاريخ الدخول';
  return null;
}

/**
 * Core conflict check. Returns every blocking booking on the same unit whose
 * dates overlap the requested range. Cancelled / checked-out bookings do not
 * block (the nights are free again).
 */
export function checkBookingConflict(
  bookings: Booking[],
  input: ConflictInput,
): ConflictResult {
  const dateError = validateDates(input.checkIn, input.checkOut);
  if (dateError) {
    return { hasConflict: true, conflicts: [], reason: dateError };
  }

  const conflicts = bookings.filter((b) => {
    if (b.unitId !== input.unitId) return false;
    if (input.ignoreBookingId && b.id === input.ignoreBookingId) return false;
    if (!BLOCKING_STATUSES.includes(b.status)) return false;
    return rangesOverlap(input.checkIn, input.checkOut, b.checkIn, b.checkOut);
  });

  if (conflicts.length === 0) {
    return { hasConflict: false, conflicts: [], reason: '' };
  }

  const first = conflicts[0];
  return {
    hasConflict: true,
    conflicts,
    reason: `التواريخ تتعارض مع حجز قائم (${first.guestName}: ${first.checkIn} → ${first.checkOut})`,
  };
}

/**
 * Return the list of blocking bookings for a unit, sorted by check-in.
 * Used by the iCal exporter to publish busy dates.
 */
export function getUnitBusyBookings(bookings: Booking[], unitId: string): Booking[] {
  return bookings
    .filter((b) => b.unitId === unitId && BLOCKING_STATUSES.includes(b.status))
    .sort((a, b) => toDay(a.checkIn) - toDay(b.checkIn));
}
