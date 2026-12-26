// VIORA — iCalendar (RFC 5545) generator & parser
// Real, spec-compliant iCal so external channels (Airbnb, Booking.com, Agoda,
// Vrbo...) can both READ our availability (export) and we can READ theirs
// (import). Tested against the VEVENT subset those platforms actually emit.

import { Booking } from '@/types';
import { getUnitBusyBookings, toDay } from '@/lib/availability';

const PRODID = '-//VIORA//Property Management//AR';

/** Format a Date (or YYYY-MM-DD) as an all-day iCal DATE value: YYYYMMDD. */
function toICalDate(date: string): string {
  return date.slice(0, 10).replace(/-/g, '');
}

/** Format a JS Date as an iCal UTC DATE-TIME: YYYYMMDDTHHMMSSZ. */
function toICalDateTimeUTC(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

/** Escape text per RFC 5545 (commas, semicolons, backslashes, newlines). */
function escapeText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/** Fold long lines to <=75 octets per RFC 5545 (line continuation). */
function foldLine(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [];
  let i = 0;
  chunks.push(line.slice(0, 75));
  i = 75;
  while (i < line.length) {
    chunks.push(' ' + line.slice(i, i + 74));
    i += 74;
  }
  return chunks.join('\r\n');
}

export interface ICalEventInput {
  uid: string;
  start: string; // YYYY-MM-DD (check-in)
  end: string; // YYYY-MM-DD (check-out, exclusive)
  summary: string;
  description?: string;
  /** Per-event nightly rate (SAR). Emitted as X-VIORA-PRICE for price sync. */
  price?: number;
}

/** Options controlling the generated calendar (price sync, etc.). */
export interface GenerateICalOptions {
  /**
   * Unit-level nightly rate (SAR). When set, emitted as a calendar-level
   * X-VIORA-RATE property so a consuming channel/feed reader can apply the
   * base rate. This is the "Price Sync" half of the bi-directional feed.
   */
  ratePerNight?: number;
}

/** Build a VCALENDAR string from busy events (all-day VEVENTs). */
export function generateICal(
  calendarName: string,
  events: ICalEventInput[],
  options: GenerateICalOptions = {},
): string {
  const now = toICalDateTimeUTC(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
  ];
  // Calendar-level base rate (price sync). Currency assumed SAR.
  if (options.ratePerNight != null && Number.isFinite(options.ratePerNight)) {
    lines.push(`X-VIORA-RATE:${Math.round(options.ratePerNight)}`);
    lines.push('X-VIORA-CURRENCY:SAR');
  }

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.uid}`);
    lines.push(`DTSTAMP:${now}`);
    // All-day events: DTSTART;VALUE=DATE and DTEND;VALUE=DATE (exclusive end).
    lines.push(`DTSTART;VALUE=DATE:${toICalDate(ev.start)}`);
    lines.push(`DTEND;VALUE=DATE:${toICalDate(ev.end)}`);
    lines.push(`SUMMARY:${escapeText(ev.summary)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);
    // Per-event nightly rate (non-standard X- prop; ignored by plain readers).
    if (ev.price != null && Number.isFinite(ev.price)) {
      lines.push(`X-VIORA-PRICE:${Math.round(ev.price)}`);
    }
    lines.push('STATUS:CONFIRMED');
    lines.push('TRANSP:OPAQUE');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Generate the export feed for a single unit from its blocking bookings. */
export function generateUnitICal(
  unitLabel: string,
  unitId: string,
  bookings: Booking[],
  options: GenerateICalOptions = {},
): string {
  const busy = getUnitBusyBookings(bookings, unitId);
  const events: ICalEventInput[] = busy.map((b) => ({
    uid: `${b.id}@viora`,
    start: b.checkIn,
    end: b.checkOut,
    summary: b.source === 'manual' ? 'محجوز - VIORA' : `محجوز - ${b.source}`,
    description: `Booking ${b.id}`,
  }));
  return generateICal(`VIORA - ${unitLabel}`, events, options);
}

// ===== PARSER (import) =====

export interface ParsedEvent {
  uid: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  summary: string;
  /** Per-event nightly rate (SAR) when the feed carries X-VIORA-PRICE / X-PRICE. */
  price?: number;
}

/** Result of parsing a feed: events + any calendar-level base rate. */
export interface ParsedCalendar {
  events: ParsedEvent[];
  /** Calendar-level nightly rate (SAR) from X-VIORA-RATE, if present. */
  ratePerNight?: number;
}

/** Unfold RFC 5545 continuation lines (CRLF/LF followed by space or tab). */
function unfold(raw: string): string {
  return raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
}

/** Convert an iCal DATE or DATE-TIME value into YYYY-MM-DD. */
function parseICalDate(value: string): string | null {
  // DATE: 20260701  |  DATE-TIME: 20260701T140000Z
  const m = value.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * Parse an iCal feed into busy events. Robust to the variations Airbnb,
 * Booking.com and Agoda emit (DATE vs DATE-TIME, optional TZID params, CRLF
 * or LF line endings, folded lines).
 */
export function parseICal(raw: string): ParsedEvent[] {
  return parseICalCalendar(raw).events;
}

/** Parse a number from an X- price property value ("450", "450.00", "SAR 450"). */
function parsePrice(value: string): number | undefined {
  const m = value.match(/(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const n = Math.round(parseFloat(m[1]));
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Full parse: events plus any calendar-level base rate. `parseICal` is kept as
 * the events-only convenience wrapper for existing callers.
 */
export function parseICalCalendar(raw: string): ParsedCalendar {
  const text = unfold(raw);
  const lines = text.split(/\r\n|\n|\r/);
  const events: ParsedEvent[] = [];
  let cur: Partial<ParsedEvent> | null = null;
  let calRate: number | undefined;

  for (const line of lines) {
    if (line.startsWith('BEGIN:VEVENT')) {
      cur = {};
      continue;
    }
    if (line.startsWith('END:VEVENT')) {
      if (cur && cur.start && cur.end) {
        events.push({
          uid: cur.uid || `${cur.start}-${cur.end}`,
          start: cur.start,
          end: cur.end,
          summary: cur.summary || 'Busy',
          price: cur.price,
        });
      }
      cur = null;
      continue;
    }

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const rawKey = line.slice(0, colon); // may contain ;params
    const value = line.slice(colon + 1).trim();
    const key = rawKey.split(';')[0].toUpperCase();

    // Calendar-level rate (outside any VEVENT).
    if (!cur) {
      if (key === 'X-VIORA-RATE' || key === 'X-RATE') {
        calRate = parsePrice(value) ?? calRate;
      }
      continue;
    }

    if (key === 'UID') cur.uid = value;
    else if (key === 'DTSTART') cur.start = parseICalDate(value) || cur.start;
    else if (key === 'DTEND') cur.end = parseICalDate(value) || cur.end;
    else if (key === 'SUMMARY') cur.summary = value;
    else if (key === 'X-VIORA-PRICE' || key === 'X-PRICE')
      cur.price = parsePrice(value) ?? cur.price;
  }

  // Keep only events that are valid date ranges
  return {
    events: events.filter((e) => toDay(e.start) < toDay(e.end)),
    ratePerNight: calRate,
  };
}
