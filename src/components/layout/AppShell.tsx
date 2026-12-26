'use client';

// AppShell — the wrapper every screen outside the marketing site renders inside.
//
// It carries the three things a screen needs to be fully bilingual:
//   • `.viora-app`      — the theme scope, and the subtree the translator walks
//   • <AutoTranslator/> — swaps Arabic → English before paint
//   • the toast and confirm hosts, so those overlays are inside that same
//     subtree and get translated with everything else
//
// Keying by language remounts the subtree on a language switch, so the DOM
// rebuilds in Arabic and the translator re-runs cleanly over it.
//
// Direction is NOT set here: `<html dir>` follows the language preference (see
// lib/prefs/preferences.ts), and pinning it per screen is what used to leave
// payment and registration pages RTL for English users.

import type { ReactNode } from 'react';
import AutoTranslator from '@/components/i18n/AutoTranslator';
import ToastHost from '@/components/ui/ToastHost';
import ConfirmHost from '@/components/ui/ConfirmHost';
import { usePreferences } from '@/components/prefs/PreferencesProvider';

export default function AppShell({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const { language } = usePreferences();
  return (
    <div key={language} className={`viora-app ${className}`.trim()}>
      <AutoTranslator />
      <ToastHost />
      <ConfirmHost />
      {children}
    </div>
  );
}
