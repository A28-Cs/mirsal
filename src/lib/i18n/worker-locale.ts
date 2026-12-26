// Worker locale helpers — pure, framework-agnostic logic for deciding which
// language a field worker should see. Arabic is the default; a worker can
// switch to another supported language manually via the language switcher.

import { UserRole } from '@/types';
import { WorkerLocale, WORKER_LOCALES, RTL_LOCALES } from './worker-dictionary';

/** Roles that get the translated worker UI. */
const WORKER_ROLES: UserRole[] = ['cleaning_worker', 'maintenance_worker'];

/** Is this role a field worker (and therefore eligible for the translated UI)? */
export function isWorkerRole(role: UserRole | undefined | null): boolean {
  return !!role && WORKER_ROLES.includes(role);
}

/** localStorage key for a worker's manual language override. */
export const WORKER_LOCALE_STORAGE_KEY = 'viora-worker-locale';

/**
 * Detect the worker's preferred locale: a saved manual choice (made via the
 * language switcher) wins. Otherwise we default to Arabic — the device/OS
 * language is *not* used, since a worker's phone being set to English (a
 * common default on shared/factory-reset devices) must not silently flip
 * their whole panel out of Arabic. Returns 'ar' on the server or when no
 * manual choice has been saved.
 */
export function detectWorkerLocale(): WorkerLocale {
  if (typeof window === 'undefined') return 'ar';

  // Manual override saved by the language switcher.
  try {
    const saved = window.localStorage.getItem(WORKER_LOCALE_STORAGE_KEY);
    if (saved && (WORKER_LOCALES as string[]).includes(saved)) {
      return saved as WorkerLocale;
    }
  } catch {
    /* ignore storage errors */
  }

  return 'ar';
}

/** Is this locale start-to-left? */
export function isRtlLocale(locale: WorkerLocale): boolean {
  return RTL_LOCALES.includes(locale);
}

/** Persist a manual language choice. */
export function saveWorkerLocale(locale: WorkerLocale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WORKER_LOCALE_STORAGE_KEY, locale);
  } catch {
    /* ignore */
  }
}
