'use client';

// useWorkerLocale — the single hook the worker-facing UI uses for translation.
//
// Behaviour:
//   • For NON-worker users (admin/operator/owner/…), it is a no-op: `enabled`
//     is false, `locale` is 'ar', and `t()` returns the Arabic source string.
//     This keeps the rest of the system exactly as it was.
//   • For WORKER users (cleaning_worker / maintenance_worker), it resolves the
//     device language (or their saved manual choice), exposes `t()` to look up
//     translations, and reports `dir` so RTL languages (ar/ur) render correctly.
//
// The locale is held in module state + a tiny subscription so every consumer
// re-renders together when the worker switches language.

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAppStore } from '@/store';
import {
  WorkerLocale,
  WORKER_DICTIONARY,
  TranslationKey,
} from './worker-dictionary';
import {
  detectWorkerLocale,
  isRtlLocale,
  isWorkerRole,
  saveWorkerLocale,
} from './worker-locale';

// ---- module-level locale store (shared across all hook consumers) ----
let currentLocale: WorkerLocale = 'ar';
let initialized = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function ensureInitialized() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  currentLocale = detectWorkerLocale();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): WorkerLocale {
  return currentLocale;
}

function getServerSnapshot(): WorkerLocale {
  return 'ar';
}

/** Imperatively change the active worker locale (used by the switcher). */
export function setWorkerLocale(locale: WorkerLocale) {
  if (locale === currentLocale) return;
  currentLocale = locale;
  saveWorkerLocale(locale);
  emit();
}

export interface UseWorkerLocale {
  /** Whether worker-language translation is active (true only for worker roles). */
  enabled: boolean;
  /** Active locale ('ar' when disabled). */
  locale: WorkerLocale;
  /** Text direction for the active locale. */
  dir: 'rtl' | 'ltr';
  /** Translate a key. Falls back to Arabic, then to the key itself. */
  t: (key: TranslationKey) => string;
  /** Switch language (persists the choice). */
  setLocale: (locale: WorkerLocale) => void;
}

export function useWorkerLocale(): UseWorkerLocale {
  const role = useAppStore((s) => s.currentUser?.role);
  const enabled = isWorkerRole(role);

  // Initialise the module locale once on the client.
  useEffect(() => {
    ensureInitialized();
    // Trigger a re-render if detection changed the locale after first paint.
    emit();
  }, []);

  const locale = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Non-workers always see Arabic source strings.
  const activeLocale: WorkerLocale = enabled ? locale : 'ar';

  const t = useCallback(
    (key: TranslationKey): string => {
      const dict = WORKER_DICTIONARY[activeLocale] ?? WORKER_DICTIONARY.ar;
      return dict[key] ?? WORKER_DICTIONARY.ar[key] ?? key;
    },
    [activeLocale]
  );

  const setLocale = useCallback((next: WorkerLocale) => {
    setWorkerLocale(next);
  }, []);

  return {
    enabled,
    locale: activeLocale,
    dir: isRtlLocale(activeLocale) ? 'rtl' : 'ltr',
    t,
    setLocale,
  };
}
