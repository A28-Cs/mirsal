// VIORA — user interface preferences (language / theme / timezone).
//
// These are *client-side* preferences: they change how the app looks and reads
// for one person on one device. They are persisted in localStorage under a
// single key and applied to <html> (lang, dir, .dark class, color-scheme) so
// both CSS and Intl formatting can react to them.
//
// Pure logic only — no React — so this module can be imported from the inline
// pre-paint script, from hooks, and from tests alike.

export type AppLanguage = 'ar' | 'en';

/** What the user picked. 'system' follows the OS/browser color scheme. */
export type ThemePreference = 'light' | 'dark' | 'system';

/** What is actually painted after resolving 'system'. */
export type ResolvedTheme = 'light' | 'dark';

export interface Preferences {
  language: AppLanguage;
  theme: ThemePreference;
  /** IANA timezone id, e.g. 'Asia/Riyadh'. */
  timezone: string;
  notifEmail: boolean;
  notifPush: boolean;
  notifTasks: boolean;
}

/** localStorage key. Kept as-is from the previous settings page so existing
 *  saved notification toggles survive the upgrade. */
export const PREFS_STORAGE_KEY = 'viora_prefs';

/** Legacy key written by the old ThemeProvider — read once, then migrated. */
export const LEGACY_THEME_KEY = 'viora-theme';

/** Default timezone for the product's primary market. */
export const DEFAULT_TIMEZONE = 'Asia/Riyadh';

export const DEFAULT_PREFERENCES: Preferences = {
  language: 'ar',
  // Light is VIORA's identity (gold on cream), so that is what a first-time
  // visitor sees on both web and mobile. Dark and "system" are opt-in from
  // Settings.
  theme: 'light',
  timezone: DEFAULT_TIMEZONE,
  notifEmail: true,
  notifPush: true,
  notifTasks: true,
};

export const LANGUAGES: AppLanguage[] = ['ar', 'en'];
export const THEME_PREFERENCES: ThemePreference[] = ['light', 'dark', 'system'];

/** Text direction for a language. */
export function dirForLanguage(language: AppLanguage): 'rtl' | 'ltr' {
  return language === 'ar' ? 'rtl' : 'ltr';
}

/** BCP-47 tag used for Intl formatting (dates, numbers, currency). */
export function localeForLanguage(language: AppLanguage): string {
  return language === 'ar' ? 'ar-SA' : 'en-GB';
}

// ----------------------------- timezone catalogue -----------------------------

export interface TimezoneOption {
  /** IANA id. */
  id: string;
  labelAr: string;
  labelEn: string;
}

/** The timezones offered in the picker (Gulf/MENA first, then common others). */
export const TIMEZONE_OPTIONS: TimezoneOption[] = [
  { id: 'Asia/Riyadh', labelAr: 'الرياض', labelEn: 'Riyadh' },
  { id: 'Asia/Dubai', labelAr: 'دبي / أبوظبي', labelEn: 'Dubai / Abu Dhabi' },
  { id: 'Asia/Kuwait', labelAr: 'الكويت', labelEn: 'Kuwait' },
  { id: 'Asia/Qatar', labelAr: 'الدوحة', labelEn: 'Doha' },
  { id: 'Asia/Bahrain', labelAr: 'المنامة', labelEn: 'Manama' },
  { id: 'Asia/Muscat', labelAr: 'مسقط', labelEn: 'Muscat' },
  { id: 'Africa/Cairo', labelAr: 'القاهرة', labelEn: 'Cairo' },
  { id: 'Asia/Amman', labelAr: 'عمّان', labelEn: 'Amman' },
  { id: 'Asia/Beirut', labelAr: 'بيروت', labelEn: 'Beirut' },
  { id: 'Asia/Baghdad', labelAr: 'بغداد', labelEn: 'Baghdad' },
  { id: 'Europe/Istanbul', labelAr: 'إسطنبول', labelEn: 'Istanbul' },
  { id: 'Africa/Casablanca', labelAr: 'الدار البيضاء', labelEn: 'Casablanca' },
  { id: 'Europe/London', labelAr: 'لندن', labelEn: 'London' },
  { id: 'Europe/Paris', labelAr: 'باريس', labelEn: 'Paris' },
  { id: 'UTC', labelAr: 'التوقيت العالمي (UTC)', labelEn: 'Coordinated Universal Time (UTC)' },
];

/** Is this a timezone id we can format with? */
export function isValidTimezone(id: string | null | undefined): boolean {
  if (!id) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: id }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** The device's own timezone, or the default when it can't be read. */
export function detectTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimezone(tz) ? tz : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * Current UTC offset of a timezone, formatted as `GMT+3` / `GMT+5:30`.
 * Computed from the runtime's own tz database so it stays DST-correct.
 */
export function timezoneOffsetLabel(timezone: string, at: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'longOffset',
    }).formatToParts(at);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    // 'GMT+03:00' → 'GMT+3'; 'GMT+05:30' → 'GMT+5:30'; 'GMT' stays.
    return raw.replace(/GMT([+-])0?(\d+):(\d\d)/, (_m, sign, h, m) =>
      m === '00' ? `GMT${sign}${h}` : `GMT${sign}${h}:${m}`,
    );
  } catch {
    return 'GMT';
  }
}

/** Localized `الرياض (GMT+3)` / `Riyadh (GMT+3)` label for a timezone id. */
export function timezoneLabel(timezone: string, language: AppLanguage): string {
  const opt = TIMEZONE_OPTIONS.find((o) => o.id === timezone);
  const name = opt ? (language === 'ar' ? opt.labelAr : opt.labelEn) : timezone;
  return `${name} (${timezoneOffsetLabel(timezone)})`;
}

// ----------------------------- read / write / apply -----------------------------

function sanitize(raw: unknown): Preferences {
  const input = (raw ?? {}) as Partial<Preferences>;
  return {
    language: LANGUAGES.includes(input.language as AppLanguage)
      ? (input.language as AppLanguage)
      : DEFAULT_PREFERENCES.language,
    theme: THEME_PREFERENCES.includes(input.theme as ThemePreference)
      ? (input.theme as ThemePreference)
      : DEFAULT_PREFERENCES.theme,
    timezone: isValidTimezone(input.timezone) ? (input.timezone as string) : DEFAULT_TIMEZONE,
    notifEmail: typeof input.notifEmail === 'boolean' ? input.notifEmail : true,
    notifPush: typeof input.notifPush === 'boolean' ? input.notifPush : true,
    notifTasks: typeof input.notifTasks === 'boolean' ? input.notifTasks : true,
  };
}

/** Read the saved preferences (defaults on the server or when unset/corrupt). */
export function readPreferences(): Preferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES };
  let stored: Partial<Preferences> = {};
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw) as Partial<Preferences>;
  } catch {
    /* corrupt payload — fall back to defaults */
  }
  // Migrate the standalone theme key written by the pre-preferences build.
  if (stored.theme === undefined) {
    try {
      const legacy = window.localStorage.getItem(LEGACY_THEME_KEY);
      if (legacy === 'light' || legacy === 'dark') stored.theme = legacy;
    } catch {
      /* ignore */
    }
  }
  return sanitize(stored);
}

/** Persist preferences (no-op when storage is unavailable). */
export function writePreferences(prefs: Preferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    // Keep the legacy key aligned so an older tab doesn't fight the new one.
    if (prefs.theme !== 'system') window.localStorage.setItem(LEGACY_THEME_KEY, prefs.theme);
    else window.localStorage.removeItem(LEGACY_THEME_KEY);
  } catch {
    /* storage may be full or blocked */
  }
}

/** Does the OS/browser currently prefer a dark color scheme? */
export function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Resolve 'system' against the current OS setting. */
export function resolveTheme(theme: ThemePreference): ResolvedTheme {
  if (theme === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return theme;
}

/**
 * Apply preferences to the document: `.dark` class, color-scheme, and the
 * html lang/dir pair. Everything else (CSS, Intl) keys off these.
 */
export function applyPreferences(prefs: Preferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const resolved = resolveTheme(prefs.theme);

  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  root.lang = prefs.language;
  root.dir = dirForLanguage(prefs.language);
}

/**
 * Inline script (stringified) run before first paint so the page never flashes
 * the wrong theme or direction. Mirrors `applyPreferences` with the same
 * storage keys, written defensively because it runs before any bundle loads.
 */
export const preferencesInitScript = `
(function(){
  try {
    var p = {};
    try { p = JSON.parse(localStorage.getItem('${PREFS_STORAGE_KEY}') || '{}') || {}; } catch(e) {}
    var t = p.theme;
    if (t !== 'light' && t !== 'dark' && t !== 'system') {
      var legacy = localStorage.getItem('${LEGACY_THEME_KEY}');
      t = (legacy === 'light' || legacy === 'dark') ? legacy : '${DEFAULT_PREFERENCES.theme}';
    }
    var dark = t === 'dark' || (t === 'system' && window.matchMedia
      && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var el = document.documentElement;
    if (dark) { el.classList.add('dark'); el.style.colorScheme = 'dark'; }
    else { el.classList.remove('dark'); el.style.colorScheme = 'light'; }
    var lang = (p.language === 'en') ? 'en' : 'ar';
    el.lang = lang;
    el.dir = lang === 'ar' ? 'rtl' : 'ltr';
  } catch(e) {}
})();
`;
