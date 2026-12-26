// VIORA — push provider registry (with safe fallback)
//
// Resolves the active push provider from env, caching the result. Mirrors
// src/lib/messages/provider.ts: if a "real" provider is requested but its
// credentials are incomplete, we log a warning and fall back to the mock
// provider so the app keeps working (dev/sandbox safe by default).
//
//   PUSH_PROVIDER = mock | fcm   (default: mock)

import type { PushProvider } from './types';
import { MockPushProvider } from './providers/mock';
import { FcmPushProvider, readFcmConfig } from './providers/fcm';

let pushCache: PushProvider | null = null;

function build(): PushProvider {
  const choice = (process.env.PUSH_PROVIDER || 'mock').toLowerCase();
  if (choice === 'fcm') {
    const cfg = readFcmConfig();
    if (cfg) return new FcmPushProvider(cfg);
    console.warn(
      '[push] PUSH_PROVIDER=fcm but FIREBASE_SERVICE_ACCOUNT_JSON missing/invalid — falling back to mock push provider.',
    );
  }
  return new MockPushProvider();
}

export function getPushProvider(): PushProvider {
  if (!pushCache) pushCache = build();
  return pushCache;
}

/** Test-only: clear the cached provider so env changes take effect. */
export function __resetPushProviderCache(): void {
  pushCache = null;
}
