'use client';

// AutoTranslator — mounts inside the dashboard / auth shells and keeps their
// DOM translated to English while the user's interface language is 'en'.
// See lib/i18n/auto-translate.ts for how (and why) the translation happens at
// the DOM level. The shells key their subtree by language, so switching back
// to Arabic remounts a fresh Arabic DOM — nothing to undo here.

import { useLayoutEffect, useRef } from 'react';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import { observeAndTranslate } from '@/lib/i18n/auto-translate';

export default function AutoTranslator() {
  const { language } = usePreferences();
  const marker = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (language !== 'en') return;
    // Translate the nearest app shell (the .viora-app wrapper this component
    // is mounted inside), before the first paint of this subtree.
    const root = marker.current?.closest('.viora-app') ?? document.body;
    return observeAndTranslate(root);
  }, [language]);

  return <span ref={marker} hidden />;
}
