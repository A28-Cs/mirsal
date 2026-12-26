'use client';

// useFormat — the date/time/money helpers from `datetime.ts`, pre-bound to the
// signed-in user's language and timezone preferences. Components call
// `const { date, time, money } = useFormat()` instead of threading the context
// through by hand.

import { useMemo } from 'react';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import {
  calendarDayInZone,
  formatDate,
  formatDateFull,
  formatDateShort,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatRelative,
  formatTime,
  formatWeekday,
  formatWith,
  todayInZone,
  type TimeContext,
} from './datetime';

type Value = Date | string | number | null | undefined;

export function useFormat() {
  const { language, timezone } = usePreferences();

  return useMemo(() => {
    const ctx: TimeContext = { language, timezone };
    return {
      ctx,
      /** `23 يوليو 2026` */
      date: (v: Value) => formatDate(v, ctx),
      /** `الخميس، 23 يوليو 2026` */
      dateFull: (v: Value) => formatDateFull(v, ctx),
      /** `23/07/2026` */
      dateShort: (v: Value) => formatDateShort(v, ctx),
      /** `03:45 م` */
      time: (v: Value) => formatTime(v, ctx),
      /** date + time */
      dateTime: (v: Value) => formatDateTime(v, ctx),
      weekday: (v: Value) => formatWeekday(v, ctx),
      relative: (v: Value) => formatRelative(v, ctx),
      /** Any other date/time shape — same locale, timezone and digits. */
      with: (v: Value, options: Intl.DateTimeFormatOptions) => formatWith(v, ctx, options),
      money: (
        amount: number | null | undefined,
        currency?: string,
        options?: Intl.NumberFormatOptions,
      ) => formatMoney(amount, ctx, currency, options),
      number: (value: number | null | undefined, options?: Intl.NumberFormatOptions) =>
        formatNumber(value, ctx, options),
      /** `YYYY-MM-DD` for the instant, in the user's timezone. */
      calendarDay: (v: Value) => calendarDayInZone(v, timezone),
      /** `YYYY-MM-DD` for now, in the user's timezone. */
      today: () => todayInZone(timezone),
    };
  }, [language, timezone]);
}
