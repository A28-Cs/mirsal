// VIORA — locale + timezone aware date/time formatting.
//
// Every user-facing timestamp should go through here so it honours the two
// preferences the user controls in Settings: the interface language (which
// decides the Intl locale and the numeral system) and the timezone (which
// decides *when* "today" starts for them).
//
// All helpers are pure and accept the language/timezone explicitly; the React
// side gets them from `usePreferences()`. They never throw: an unparseable date
// or an unknown timezone degrades to a readable fallback.

import { localeForLanguage, type AppLanguage } from '@/lib/prefs/preferences';

export interface TimeContext {
  language: AppLanguage;
  timezone: string;
}

/** Accepts Date | ISO string | epoch ms. Returns null when unparseable. */
export function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Explicit numbering system per language — don't rely on the locale's
 *  implicit ICU default, which can vary across Node/browser runtimes. */
function numberingSystemFor(language: AppLanguage): 'arab' | 'latn' {
  return language === 'ar' ? 'arab' : 'latn';
}

function format(
  value: Date | string | number | null | undefined,
  ctx: TimeContext,
  options: Intl.DateTimeFormatOptions,
  fallback = '—',
): string {
  const date = toDate(value);
  if (!date) return fallback;
  try {
    return new Intl.DateTimeFormat(localeForLanguage(ctx.language), {
      timeZone: ctx.timezone,
      numberingSystem: numberingSystemFor(ctx.language),
      ...options,
    }).format(date);
  } catch {
    // Unknown timezone or an exotic option set — fall back to ISO-ish output.
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/** `23 يوليو 2026` / `23 July 2026` */
export function formatDate(value: Date | string | number | null | undefined, ctx: TimeContext) {
  return format(value, ctx, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** `23/07/2026` — compact, for tables and chips. */
export function formatDateShort(value: Date | string | number | null | undefined, ctx: TimeContext) {
  return format(value, ctx, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** `03:45 م` / `3:45 PM` */
export function formatTime(value: Date | string | number | null | undefined, ctx: TimeContext) {
  return format(value, ctx, { hour: '2-digit', minute: '2-digit' });
}

/** Date + time in one string. */
export function formatDateTime(value: Date | string | number | null | undefined, ctx: TimeContext) {
  return format(value, ctx, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Weekday + full date in one string, e.g. `الخميس، 23 يوليو 2026`. */
export function formatDateFull(value: Date | string | number | null | undefined, ctx: TimeContext) {
  return format(value, ctx, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** Weekday name, e.g. `الخميس` / `Thursday`. */
export function formatWeekday(value: Date | string | number | null | undefined, ctx: TimeContext) {
  return format(value, ctx, { weekday: 'long' });
}

/**
 * The calendar day (`YYYY-MM-DD`) that an instant falls on *in the user's
 * timezone*. Use this — not `toISOString().slice(0,10)` — whenever a booking
 * or task is grouped by day, otherwise late-evening records in GMT+3 land on
 * the previous day.
 */
export function calendarDayInZone(
  value: Date | string | number | null | undefined,
  timezone: string,
): string | null {
  const date = toDate(value);
  if (!date) return null;
  try {
    // 'en-CA' formats as YYYY-MM-DD, which is exactly the key shape we want.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** `today` in the user's timezone, as `YYYY-MM-DD`. */
export function todayInZone(timezone: string): string {
  return calendarDayInZone(new Date(), timezone) ?? new Date().toISOString().slice(0, 10);
}

/** Relative wording for recent activity: `قبل 5 دقائق` / `5 minutes ago`. */
export function formatRelative(
  value: Date | string | number | null | undefined,
  ctx: TimeContext,
  now: Date = new Date(),
): string {
  const date = toDate(value);
  if (!date) return '—';
  const diffSeconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 7],
    ['week', 4.345],
    ['month', 12],
    ['year', Number.POSITIVE_INFINITY],
  ];

  let amount = diffSeconds;
  for (const [unit, step] of units) {
    if (Math.abs(amount) < step || unit === 'year') {
      try {
        return new Intl.RelativeTimeFormat(localeForLanguage(ctx.language), {
          numeric: 'auto',
        }).format(Math.round(amount), unit);
      } catch {
        return formatDateTime(date, ctx);
      }
    }
    amount /= step;
  }
  return formatDateTime(date, ctx);
}

/**
 * A date/time shape the named helpers above don't cover (month only, day +
 * short month, 24-hour time …). Goes through the same locale, timezone and
 * numbering system, so one-off formats never drift back to `toLocaleString`.
 */
export function formatWith(
  value: Date | string | number | null | undefined,
  ctx: TimeContext,
  options: Intl.DateTimeFormatOptions,
): string {
  return format(value, ctx, options);
}

/**
 * Currency amount in the active language (SAR by default).
 *
 * Whole-riyal amounts render without decimals; anything with fractions keeps
 * up to two. Pass `options` to override — e.g. force `.00` on an invoice line.
 */
export function formatMoney(
  amount: number | null | undefined,
  ctx: TimeContext,
  currency = 'SAR',
  options?: Intl.NumberFormatOptions,
): string {
  if (amount == null || Number.isNaN(amount)) return '—';
  try {
    return new Intl.NumberFormat(localeForLanguage(ctx.language), {
      style: 'currency',
      currency,
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
      numberingSystem: numberingSystemFor(ctx.language),
      ...options,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** A plain number (count, percentage, decimal — no currency) in the active
 *  language's digits, with thousands separators. Pass `options` for
 *  percent/decimal-place control, e.g. `formatNumber(0.42, ctx, { style: 'percent' })`. */
export function formatNumber(
  value: number | null | undefined,
  ctx: TimeContext,
  options?: Intl.NumberFormatOptions,
): string {
  if (value == null || Number.isNaN(value)) return '—';
  try {
    return new Intl.NumberFormat(localeForLanguage(ctx.language), {
      numberingSystem: numberingSystemFor(ctx.language),
      ...options,
    }).format(value);
  } catch {
    return String(value);
  }
}
