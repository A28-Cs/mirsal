// VIORA — smart-lock provider registry
//
// All lock hardware integrations sit behind a single interface
// (LockProviderClient, in ./types). The app only ever talks to
// `getLockProvider()`, so swapping the mock simulator for a real vendor is a
// config change, not a code change — exactly like the OTP email provider.
//
//   LOCK_PROVIDER=mock     (default)  -> MockLockProvider: everything simulated.
//   LOCK_PROVIDER=ttlock              -> TtlockProvider: real TTLock hardware,
//                                        IF the TTLOCK_* credentials are present.
//
// SAFE FALLBACK: if a real provider is selected but its credentials are missing
// or incomplete, we log a warning and fall back to the mock so the app keeps
// working (and never leaks a half-configured "live" state).

import { MockLockProvider } from './providers/mock';
import { TtlockProvider } from './providers/ttlock';
import { readTtlockConfig } from './providers/ttlock-auth';
import { resolveTtlockConfig } from '@/lib/settings/app-settings';
import type { LockProviderClient } from './types';

// Re-export the contract so existing imports keep working.
export type {
  LockProviderClient,
  ProvisionCodeInput,
  ProvisionCodeResult,
  LockStatusReading,
} from './types';

let cached: LockProviderClient | null = null;

function build(): LockProviderClient {
  const name = (process.env.LOCK_PROVIDER ?? 'mock').toLowerCase();

  switch (name) {
    case 'ttlock': {
      const cfg = readTtlockConfig();
      if (!cfg) {
        console.warn(
          '[locks] LOCK_PROVIDER=ttlock but TTLOCK_* env vars are incomplete — ' +
            'falling back to the mock simulator. Set TTLOCK_CLIENT_ID, ' +
            'TTLOCK_CLIENT_SECRET, TTLOCK_USERNAME, TTLOCK_PASSWORD to go live.',
        );
        return new MockLockProvider();
      }
      return new TtlockProvider(cfg);
    }
    case 'mock':
    default:
      return new MockLockProvider();
  }
}

/**
 * Resolve the active lock provider (cached for the process lifetime).
 * Controlled by LOCK_PROVIDER; falls back to mock when a real provider is
 * selected without complete credentials.
 */
export function getLockProvider(): LockProviderClient {
  if (!cached) cached = build();
  return cached;
}

/**
 * DB-aware resolution of the active lock provider.
 *
 * Precedence: an admin-configured TTLock integration stored in `app_settings`
 * (enabled + complete credentials) wins over the env-based `getLockProvider()`.
 * When the DB config is absent/disabled/incomplete we fall back to the env
 * provider (which itself falls back to the mock simulator).
 *
 * This mirrors `resolveChannelManagerProvider` / `resolveWhatsAppProvider`.
 */
export async function resolveLockProvider(): Promise<LockProviderClient> {
  try {
    const cfg = await resolveTtlockConfig();
    if (cfg.enabled && cfg.complete && cfg.config) {
      return new TtlockProvider(cfg.config);
    }
  } catch (err) {
    console.warn('[locks] resolveLockProvider: DB config unavailable, using env provider', err);
  }
  return getLockProvider();
}

/** True when no real lock hardware is wired up (i.e. we're simulating). */
export function isMockLocks(): boolean {
  return !getLockProvider().live;
}

/**
 * DB-aware "is this live" check — resolves the effective provider (DB > env)
 * and returns whether it talks to real hardware.
 */
export async function resolveLockProviderLive(): Promise<boolean> {
  const provider = await resolveLockProvider();
  return provider.live;
}

/** Human-readable name of the active provider (for status/UI). */
export function activeProviderName(): string {
  return getLockProvider().name;
}

/** Reset the cached provider — used in tests after changing env. */
export function __resetLockProviderCache(): void {
  cached = null;
}
