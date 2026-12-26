// VIORA — Channel Manager provider registry.
//
// Resolves the active aggregator provider from env, with a safe fallback to the
// mock provider when nothing is configured (so dev/sandbox always works).
//
//   CHANNEL_MANAGER_PROVIDER = mock | channex   (default: mock)
//   CHANNEX_API_URL, CHANNEX_API_KEY, CHANNEX_PROPERTY_ID  (for channex)
//
// Switching from the simulated mock to a real aggregator is purely an env
// change — no code elsewhere is aware of which provider is active.

import type { ChannelManagerProvider } from './types';
import { MockChannelManagerProvider } from './providers/mock';
import {
  ChannexChannelManagerProvider,
  readChannexConfig,
} from './providers/channex';
import { resolveChannexConfig } from '@/lib/settings/app-settings';

let cached: ChannelManagerProvider | null = null;

function build(): ChannelManagerProvider {
  const choice = (process.env.CHANNEL_MANAGER_PROVIDER || 'mock').toLowerCase();
  if (choice === 'channex') {
    const cfg = readChannexConfig();
    if (cfg) return new ChannexChannelManagerProvider(cfg);
    // Misconfigured -> fall back to mock rather than crash.
    console.warn('[CM] CHANNEL_MANAGER_PROVIDER=channex but config missing; using mock.');
  }
  return new MockChannelManagerProvider();
}

/**
 * Env-only synchronous resolver (kept for callers that cannot await).
 * Prefer {@link resolveChannelManagerProvider} which also honours the
 * admin's dashboard-configured Channex settings stored in `app_settings`.
 */
export function getChannelManagerProvider(): ChannelManagerProvider {
  if (!cached) cached = build();
  return cached;
}

/**
 * Resolve the active provider taking runtime DB settings into account.
 * Channex config entered by an admin in Settings (app_settings) wins over env;
 * falls back to the mock provider when nothing is configured/enabled.
 * Not cached — the admin can change credentials at any time.
 */
export async function resolveChannelManagerProvider(): Promise<ChannelManagerProvider> {
  try {
    const cfg = await resolveChannexConfig();
    if (cfg.enabled && cfg.complete && cfg.baseUrl && cfg.apiKey) {
      return new ChannexChannelManagerProvider({
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        propertyId: cfg.propertyId ?? undefined,
      });
    }
  } catch (err) {
    console.warn('[CM] resolveChannelManagerProvider failed; using env/mock.', err);
  }
  // Fall back to the env-based resolution (which itself falls back to mock).
  return getChannelManagerProvider();
}

/** True when no live aggregator is configured (mock mode). */
export function isMockChannelManager(): boolean {
  return !getChannelManagerProvider().live;
}

/** Reset the cached provider (tests / after env change). */
export function __resetChannelManagerCache(): void {
  cached = null;
}
