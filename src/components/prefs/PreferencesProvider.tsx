'use client';

// PreferencesProvider — one React context for the three cross-cutting UI
// preferences: language (ar/en), theme (light/dark/system) and timezone.
//
// Responsibilities:
//   • hold the preferences in state, seeded from localStorage;
//   • re-apply them to <html> (lang / dir / .dark / color-scheme) on change;
//   • follow the OS color scheme live while the theme is 'system';
//   • expose `t()` for translation and `formatDateTime()`-style helpers via
//     the returned language + timezone.
//
// The pre-paint inline script in the root layout has already applied the saved
// values to <html>, so the first render matches the DOM and no flash occurs.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  applyPreferences,
  detectTimezone,
  dirForLanguage,
  localeForLanguage,
  readPreferences,
  resolveTheme,
  writePreferences,
  DEFAULT_PREFERENCES,
  type AppLanguage,
  type Preferences,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/prefs/preferences';
import { translate, type TranslationKey } from '@/lib/i18n/dictionary';

export interface PreferencesContextValue {
  prefs: Preferences;
  language: AppLanguage;
  /** Text direction implied by the language. */
  dir: 'rtl' | 'ltr';
  /** BCP-47 tag for Intl formatting. */
  locale: string;
  /** The user's choice ('system' included). */
  theme: ThemePreference;
  /** What is actually painted right now. */
  resolvedTheme: ResolvedTheme;
  timezone: string;
  setLanguage: (language: AppLanguage) => void;
  setTheme: (theme: ThemePreference) => void;
  setTimezone: (timezone: string) => void;
  /** Update any subset of the preferences at once. */
  update: (patch: Partial<Preferences>) => void;
  /** Translate a dictionary key into the active language. */
  t: (key: TranslationKey) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

// -- OS color-scheme, as an external store -----------------------------------
// Subscribing this way (instead of setState-in-effect) keeps the provider free
// of cascading renders and gives SSR a stable `false` snapshot.
function subscribeSystemDark(listener: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const getSystemDarkServer = () => false;

export function PreferencesProvider({ children }: { children: ReactNode }) {
  // Lazy initializer: reads localStorage during the first client render, which
  // matches what the pre-paint script already put on <html>.
  const [prefs, setPrefs] = useState<Preferences>(() =>
    typeof window === 'undefined' ? DEFAULT_PREFERENCES : readPreferences(),
  );
  const systemDark = useSyncExternalStore(
    subscribeSystemDark,
    getSystemDark,
    getSystemDarkServer,
  );

  // Keep <html> in sync with the preferences — and, while the theme is
  // 'system', with the OS color scheme too (hence the systemDark dependency).
  useEffect(() => {
    applyPreferences(prefs);
  }, [prefs, systemDark]);

  const update = useCallback((patch: Partial<Preferences>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      writePreferences(next);
      applyPreferences(next);
      return next;
    });
  }, []);

  const setLanguage = useCallback((language: AppLanguage) => update({ language }), [update]);
  const setTheme = useCallback((theme: ThemePreference) => update({ theme }), [update]);
  const setTimezone = useCallback((timezone: string) => update({ timezone }), [update]);

  const value = useMemo<PreferencesContextValue>(() => {
    const resolvedTheme: ResolvedTheme =
      prefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : prefs.theme;
    return {
      prefs,
      language: prefs.language,
      dir: dirForLanguage(prefs.language),
      locale: localeForLanguage(prefs.language),
      theme: prefs.theme,
      resolvedTheme,
      timezone: prefs.timezone,
      setLanguage,
      setTheme,
      setTimezone,
      update,
      t: (key: TranslationKey) => translate(key, prefs.language),
    };
  }, [prefs, systemDark, setLanguage, setTheme, setTimezone, update]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

/**
 * Access the active preferences. Outside a provider (e.g. an isolated unit
 * test) it degrades to the defaults with no-op setters rather than throwing.
 */
export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (ctx) return ctx;
  const noop = () => {};
  return {
    prefs: DEFAULT_PREFERENCES,
    language: DEFAULT_PREFERENCES.language,
    dir: dirForLanguage(DEFAULT_PREFERENCES.language),
    locale: localeForLanguage(DEFAULT_PREFERENCES.language),
    theme: DEFAULT_PREFERENCES.theme,
    resolvedTheme: resolveTheme(DEFAULT_PREFERENCES.theme),
    timezone: DEFAULT_PREFERENCES.timezone,
    setLanguage: noop,
    setTheme: noop,
    setTimezone: noop,
    update: noop,
    t: (key: TranslationKey) => translate(key, DEFAULT_PREFERENCES.language),
  };
}

/** Shorthand for components that only need translation. */
export function useT(): (key: TranslationKey) => string {
  return usePreferences().t;
}

/** The device timezone, exposed so the settings picker can offer "use device". */
export { detectTimezone };
