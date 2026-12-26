import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  TIMEZONE_OPTIONS,
  dirForLanguage,
  isValidTimezone,
  localeForLanguage,
  timezoneLabel,
  timezoneOffsetLabel,
} from '@/lib/prefs/preferences';
import {
  calendarDayInZone,
  formatDate,
  formatDateFull,
  formatMoney,
  formatTime,
  todayInZone,
} from '@/lib/time/datetime';
import { DICTIONARY, pickLabel, translate } from '@/lib/i18n/dictionary';
import { ROUTE_ACCESS, ROUTE_ORDER, routeLabel } from '@/lib/route-permissions';

describe('preferences', () => {
  it('defaults to Arabic, the light theme and Riyadh time', () => {
    expect(DEFAULT_PREFERENCES.language).toBe('ar');
    // The brand look is light; dark/system are explicit choices.
    expect(DEFAULT_PREFERENCES.theme).toBe('light');
    expect(DEFAULT_PREFERENCES.timezone).toBe('Asia/Riyadh');
  });

  it('maps a language to its direction and Intl locale', () => {
    expect(dirForLanguage('ar')).toBe('rtl');
    expect(dirForLanguage('en')).toBe('ltr');
    expect(localeForLanguage('ar')).toBe('ar-SA');
    expect(localeForLanguage('en')).toBe('en-GB');
  });

  it('only accepts time zones the runtime can format with', () => {
    expect(isValidTimezone('Asia/Riyadh')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
    expect(isValidTimezone(null)).toBe(false);
  });

  it('offers only valid zones in the picker', () => {
    for (const option of TIMEZONE_OPTIONS) {
      expect(isValidTimezone(option.id), option.id).toBe(true);
      expect(option.labelAr).not.toBe('');
      expect(option.labelEn).not.toBe('');
    }
  });

  it('labels a zone with its current offset in both languages', () => {
    // Riyadh has no DST, so this holds year-round.
    expect(timezoneOffsetLabel('Asia/Riyadh')).toBe('GMT+3');
    expect(timezoneOffsetLabel('UTC')).toBe('GMT+0');
    expect(timezoneLabel('Asia/Riyadh', 'ar')).toBe('الرياض (GMT+3)');
    expect(timezoneLabel('Asia/Riyadh', 'en')).toBe('Riyadh (GMT+3)');
  });
});

describe('date formatting', () => {
  // 2026-07-23T22:30:00Z is already the 24th in Riyadh (+3).
  const instant = '2026-07-23T22:30:00.000Z';

  it('formats in the selected language', () => {
    expect(formatDate(instant, { language: 'en', timezone: 'UTC' })).toBe('23 July 2026');
    expect(formatDate(instant, { language: 'ar', timezone: 'UTC' })).toContain('يوليو');
  });

  it('shifts the clock into the selected zone', () => {
    const utc = formatTime(instant, { language: 'en', timezone: 'UTC' });
    const riyadh = formatTime(instant, { language: 'en', timezone: 'Asia/Riyadh' });
    expect(utc).not.toBe(riyadh);
    expect(utc).toContain('22:30');
    expect(riyadh).toContain('01:30');
  });

  it('resolves the calendar day in the user zone, not in UTC', () => {
    expect(calendarDayInZone(instant, 'UTC')).toBe('2026-07-23');
    expect(calendarDayInZone(instant, 'Asia/Riyadh')).toBe('2026-07-24');
    expect(todayInZone('Asia/Riyadh')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('names the weekday alongside the date', () => {
    expect(formatDateFull(instant, { language: 'en', timezone: 'UTC' })).toContain('Thursday');
  });

  it('degrades instead of throwing on bad input', () => {
    const ctx = { language: 'en', timezone: 'Asia/Riyadh' } as const;
    expect(formatDate(null, ctx)).toBe('—');
    expect(formatDate('not-a-date', ctx)).toBe('—');
    expect(formatMoney(null, ctx)).toBe('—');
    expect(formatMoney(1500, ctx)).toContain('1,500');
  });
});

describe('dictionary', () => {
  it('has both languages filled in for every key', () => {
    for (const [key, phrase] of Object.entries(DICTIONARY)) {
      expect(phrase.ar, key).not.toBe('');
      expect(phrase.en, key).not.toBe('');
    }
  });

  it('falls back to Arabic rather than showing a raw key', () => {
    expect(translate('settings.title', 'en')).toBe('Settings');
    expect(translate('settings.title', 'ar')).toBe('الإعدادات');
  });

  it('picks the right side of a { label, labelAr } config entry', () => {
    const role = { label: 'Admin', labelAr: 'الإدارة الرئيسية' };
    expect(pickLabel(role, 'en')).toBe('Admin');
    expect(pickLabel(role, 'ar')).toBe('الإدارة الرئيسية');
    expect(pickLabel(undefined, 'en', 'fallback')).toBe('fallback');
  });
});

describe('sidebar route labels', () => {
  it('has an English label for every navigable route', () => {
    for (const href of ROUTE_ORDER) {
      expect(ROUTE_ACCESS[href]?.labelEn, href).toBeTruthy();
      expect(routeLabel(href, 'en'), href).toBe(ROUTE_ACCESS[href].labelEn);
      expect(routeLabel(href, 'ar'), href).toBe(ROUTE_ACCESS[href].labelAr);
    }
  });

  it('returns the path itself for an unknown route', () => {
    expect(routeLabel('/nope', 'en')).toBe('/nope');
  });
});
