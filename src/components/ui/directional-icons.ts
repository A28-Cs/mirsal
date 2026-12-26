'use client';

// Arrows that mean "previous/next" and "back" point the opposite way in Arabic
// and English. The app was authored right-to-left, so every chevron and arrow
// was hardcoded to its RTL meaning — in English mode "previous" pointed forward
// and every back-link pointed the wrong way.
//
// These follow `<html dir>`, which follows the language preference.
//
//   const { Prev, Next } = useDirectionalIcons();
//   <button aria-label="الصفحة السابقة"><Prev size={16} /></button>

import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { usePreferences } from '@/components/prefs/PreferencesProvider';

export interface DirectionalIcons {
  /** Step backwards through a sequence — pages, months, weeks. */
  Prev: LucideIcon;
  /** Step forwards through a sequence. */
  Next: LucideIcon;
  /** Leave this screen for the one it was opened from. */
  Back: LucideIcon;
  /** Follow a link onwards — "view the property page", "manage all tasks". */
  Forward: LucideIcon;
}

export function useDirectionalIcons(): DirectionalIcons {
  const { dir } = usePreferences();
  const rtl = dir === 'rtl';
  return {
    Prev: rtl ? ChevronRight : ChevronLeft,
    Next: rtl ? ChevronLeft : ChevronRight,
    Back: rtl ? ArrowRight : ArrowLeft,
    Forward: rtl ? ArrowLeft : ArrowRight,
  };
}
