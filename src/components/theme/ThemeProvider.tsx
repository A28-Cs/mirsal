'use client';

// ThemeProvider — thin compatibility layer over the unified preferences store.
//
// The theme is now one of three user preferences (language / theme / timezone)
// owned by `PreferencesProvider`, which also handles the 'system' option and
// the html lang/dir pair. This module keeps the older `useTheme()` API alive
// for the marketing shell's light/dark toggle so that component did not need to
// change: `theme` here is the *resolved* light|dark, and toggling writes an
// explicit choice (never 'system').

import type { ReactNode } from 'react';
import {
  PreferencesProvider,
  usePreferences,
} from '@/components/prefs/PreferencesProvider';
import { preferencesInitScript } from '@/lib/prefs/preferences';

export type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
}

/**
 * App-wide provider. Wraps the preferences provider so a single mount at the
 * root layout gives every screen language, theme and timezone.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return <PreferencesProvider>{children}</PreferencesProvider>;
}

/** Access the resolved theme + a light/dark toggle. */
export function useTheme(): ThemeContextValue {
  const { resolvedTheme, setTheme } = usePreferences();
  return {
    theme: resolvedTheme,
    setTheme,
    toggleTheme: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
  };
}

/** Inline script (stringified) that applies theme + direction before paint. */
export const themeInitScript = preferencesInitScript;
