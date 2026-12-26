// VIORA — dashboard UI dictionary (Arabic / English).
//
// Scope: the chrome that surrounds every page (sidebar, header, shared
// actions) plus the Settings screen, where the language is chosen. Individual
// feature pages are still authored in Arabic; add their keys here as they are
// localized and they will pick the active language up automatically.
//
// This is deliberately a plain typed record rather than a full i18n runtime:
// no async loading, no interpolation engine, and a missing translation always
// falls back to Arabic (the source language) instead of showing a raw key.

// Wording rules, the glossary and the message templates: docs/UX_WRITING.md
// A key here IS the Arabic string rendered on screen — change one and you must
// change the other, in the same commit. `npm run audit:i18n` enforces it.
import type { AppLanguage } from '@/lib/prefs/preferences';

export interface Phrase {
  ar: string;
  en: string;
}

export const DICTIONARY = {
  // -- shared chrome ----------------------------------------------------------
  'app.tagline': { ar: 'إدارة الشقق الذكية', en: 'Smart Apartment Mgmt' },
  'common.logout': { ar: 'تسجيل الخروج', en: 'Sign out' },
  'common.backHome': { ar: 'العودة للصفحة الرئيسية', en: 'Back to Home' },
  'common.save': { ar: 'حفظ', en: 'Save' },
  'common.cancel': { ar: 'إلغاء', en: 'Cancel' },
  'common.loading': { ar: 'جارٍ التحميل…', en: 'Loading…' },
  'common.soon': { ar: 'قريباً', en: 'Coming soon' },
  'common.adminOnly': { ar: 'للمدير فقط', en: 'Admin only' },
  'common.saved': { ar: 'تم الحفظ', en: 'Saved' },
  'common.test': { ar: 'اختبار الاتصال', en: 'Test connection' },
  'common.send': { ar: 'إرسال', en: 'Send' },
  'common.user': { ar: 'مستخدم', en: 'User' },

  // -- header ----------------------------------------------------------------
  'header.search': {
    ar: 'بحث في النظام (حجوزات، عقارات، مستخدمين…)',
    en: 'Search bookings, properties, users…',
  },
  'header.noResults': { ar: 'لا توجد نتائج مطابقة', en: 'No matching results' },
  'header.notifications': { ar: 'التنبيهات', en: 'Notifications' },
  'header.markAllRead': { ar: 'تعليم الكل كمقروء', en: 'Mark all as read' },
  'header.noNotifications': { ar: 'لا توجد تنبيهات جديدة', en: 'No new notifications' },

  // -- settings: page + sections ----------------------------------------------
  'settings.title': { ar: 'الإعدادات', en: 'Settings' },
  'settings.subtitle': { ar: 'إدارة حسابك وتفضيلاتك', en: 'Manage your account and preferences' },
  'settings.email': { ar: 'البريد', en: 'Email' },
  'settings.phone': { ar: 'الجوال', en: 'Phone' },

  'settings.notifications': { ar: 'الإشعارات', en: 'Notifications' },
  'settings.notifEmail': { ar: 'إشعارات البريد الإلكتروني', en: 'Email notifications' },
  'settings.notifPush': { ar: 'الإشعارات الفورية', en: 'Push notifications' },
  'settings.notifTasks': { ar: 'تنبيهات المهام والصيانة', en: 'Task & maintenance alerts' },

  'settings.display': { ar: 'العرض واللغة والتوقيت', en: 'Display, language & time' },
  'settings.language': { ar: 'لغة الواجهة', en: 'Interface language' },
  'settings.languageHint': {
    ar: 'يتم تطبيق اللغة واتجاه الصفحة فوراً على كل الشاشات.',
    en: 'Language and page direction apply immediately across the app.',
  },
  'settings.theme': { ar: 'المظهر', en: 'Appearance' },
  'settings.themeLight': { ar: 'فاتح', en: 'Light' },
  'settings.themeDark': { ar: 'داكن', en: 'Dark' },
  'settings.themeSystem': { ar: 'حسب النظام', en: 'System' },
  'settings.themeHint': {
    ar: '«حسب النظام» يتبع إعداد جهازك ويتغير معه تلقائياً.',
    en: '“System” follows your device setting and switches with it.',
  },
  'settings.timezone': { ar: 'المنطقة الزمنية', en: 'Time zone' },
  'settings.timezoneHint': {
    ar: 'تُعرض كل التواريخ والأوقات في التطبيق حسب هذه المنطقة.',
    en: 'All dates and times in the app are shown in this zone.',
  },
  'settings.timezoneDevice': { ar: 'استخدام توقيت الجهاز', en: 'Use device time zone' },
  'settings.timePreview': { ar: 'الوقت الحالي', en: 'Current time' },

  'settings.security': { ar: 'الأمان والخصوصية', en: 'Security & privacy' },
  'settings.privacyPolicy': { ar: 'سياسة الخصوصية', en: 'Privacy policy' },
  'settings.terms': { ar: 'شروط الاستخدام', en: 'Terms of use' },
  'settings.sessions': { ar: 'إدارة الجلسات', en: 'Manage sessions' },
  'settings.copyright': {
    ar: 'VIORA © 2026 — جميع الحقوق محفوظة',
    en: 'VIORA © 2026 — All rights reserved',
  },
} as const satisfies Record<string, Phrase>;

export type TranslationKey = keyof typeof DICTIONARY;

/** Translate a key into the given language (falls back to Arabic, then key). */
export function translate(key: TranslationKey, language: AppLanguage): string {
  const phrase = DICTIONARY[key] as Phrase | undefined;
  if (!phrase) return key;
  return (language === 'en' ? phrase.en : phrase.ar) || phrase.ar || key;
}

/**
 * Pick the right side of an existing `{ label, labelAr }` config record — the
 * shape used across `lib/config.ts` for roles, statuses and categories.
 */
export function pickLabel(
  entry: { label?: string; labelAr?: string } | undefined,
  language: AppLanguage,
  fallback = '',
): string {
  if (!entry) return fallback;
  const value = language === 'en' ? entry.label : entry.labelAr;
  return value || entry.labelAr || entry.label || fallback;
}

/**
 * Pick the right side of a `{ x, xAr }` pair stored on a record — notification
 * titles and bodies, which are composed on the server (with guest names, unit
 * numbers and dates spliced in) and so can never go through the DOM
 * translator. Both sides are written at creation time; this chooses one.
 */
export function pickText(
  en: string | undefined,
  ar: string | undefined,
  language: AppLanguage,
): string {
  const value = language === 'en' ? en : ar;
  return value || ar || en || '';
}
