// VIORA — Calendar view utilities
//
// Small, framework-agnostic date helpers shared by the Smart Calendar
// (bookings) and the Operational Calendar (cleaning + maintenance tasks).
// Everything is anchored at UTC midnight to match the availability engine so
// day boundaries never drift by timezone. A calendar "view" is one of:
//   - 'month' : a 6-week grid (Sun-anchored, Arabic week)
//   - 'week'  : the 7 days of the week containing the anchor date
//   - 'day'   : a single day
//
// All functions take/return YYYY-MM-DD strings or UTC-midnight ms so they line
// up with Task.scheduledDate and Booking.checkIn/checkOut.

import { formatNumber } from '@/lib/time/datetime';

export type CalendarViewMode = 'month' | 'week' | 'day';

// No thousands grouping: every number here is a day-of-month (1-31) or a bare
// year (e.g. 2026), neither of which should ever show a grouping separator.
const ar = (n: number) => formatNumber(n, { language: 'ar', timezone: 'UTC' }, { useGrouping: false });

export const DAY_MS = 86_400_000;

export const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

// Sunday-first Arabic weekday names (getUTCDay(): 0 = Sunday).
export const AR_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const AR_WEEKDAYS_SHORT = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

/** UTC-midnight ms for a YYYY-MM-DD (or ISO) string. */
export function dayMs(date: string): number {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/** Format a UTC-midnight ms back to YYYY-MM-DD. */
export function msToStr(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Today at UTC midnight (ms) — tracks the real system date. */
export function todayMs(): number {
  const n = new Date();
  return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
}

/** Start-of-week (Sunday) ms for the week containing `ms`. */
export function startOfWeek(ms: number): number {
  const weekday = new Date(ms).getUTCDay(); // 0 = Sunday
  return ms - weekday * DAY_MS;
}

/** The 7 UTC-midnight ms values of the week containing `ms` (Sun→Sat). */
export function weekDays(ms: number): number[] {
  const start = startOfWeek(ms);
  return Array.from({ length: 7 }, (_, i) => start + i * DAY_MS);
}

/**
 * The days of a month grid, padded to full weeks (Sun-anchored). Each cell is
 * either a UTC-midnight ms or null for a leading/trailing blank. Always returns
 * whole weeks (multiple of 7).
 */
export function monthGrid(year: number, month: number): (number | null)[] {
  const first = Date.UTC(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadBlanks = new Date(first).getUTCDay(); // weekday of the 1st
  const cells: (number | null)[] = [];
  for (let i = 0; i < leadBlanks; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(Date.UTC(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** Advance an anchor date by one view-unit (month/week/day), forward or back. */
export function shiftAnchor(anchorMs: number, view: CalendarViewMode, dir: 1 | -1): number {
  if (view === 'day') return anchorMs + dir * DAY_MS;
  if (view === 'week') return anchorMs + dir * 7 * DAY_MS;
  // month
  const d = new Date(anchorMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + dir, 1);
}

/** Human-readable Arabic title for the current view + anchor. */
export function viewTitle(anchorMs: number, view: CalendarViewMode): string {
  const d = new Date(anchorMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (view === 'month') return `${AR_MONTHS[m]} ${ar(y)}`;
  if (view === 'day') {
    return `${AR_WEEKDAYS[d.getUTCDay()]} ${ar(d.getUTCDate())} ${AR_MONTHS[m]} ${ar(y)}`;
  }
  // week: show the range
  const days = weekDays(anchorMs);
  const s = new Date(days[0]);
  const e = new Date(days[6]);
  const sLabel = `${ar(s.getUTCDate())} ${AR_MONTHS[s.getUTCMonth()]}`;
  const eLabel = `${ar(e.getUTCDate())} ${AR_MONTHS[e.getUTCMonth()]} ${ar(e.getUTCFullYear())}`;
  return `${sLabel} — ${eLabel}`;
}
