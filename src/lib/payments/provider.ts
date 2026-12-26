// VIORA — payment provider resolution (DB settings > env, with safe fallback)
//
// Mirrors resolveEmailProvider() in src/lib/messages/provider.ts: an admin can
// configure Tap from the dashboard (stored in app_settings, secret key
// encrypted at rest) and that wins over the PAYMENT_PROVIDER / TAP_* env vars.
// Swapping mock -> real is a config change — never a code change, and never a
// redeploy.
//
//   DB (app_settings)                       > env
//   payments_provider / payments_tap_*        PAYMENT_PROVIDER / TAP_SECRET_KEY / ...
//
// NOTHING IS CACHED HERE. This module previously memoised the provider for the
// entire process lifetime (`let cache`), which meant a credential change could
// not take effect without a restart — the exact problem the settings work
// exists to remove. Building a provider is a couple of string reads plus the
// 5s app-settings cache, so there is nothing worth caching.
//
// Moyasar support was removed (Tap is the sole real gateway) — if it's ever
// needed again, the last implementation is in git history (search for
// `providers/moyasar.ts`).

import type {
  PaymentProviderClient,
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentStatusReading,
  WebhookInput,
  WebhookEvent,
} from './types';
import { MockPaymentProvider } from './providers/mock';
import { TapProvider, readTapConfig } from './providers/tap';
import { resolvePaymentConfig, isProductionRuntime } from '@/lib/settings/app-settings';

/**
 * Fails loudly instead of silently mocking. Returned by
 * resolvePaymentProvider() in production whenever no real gateway resolves.
 *
 * The mock provider reports success for everything — for payments that means
 * a booking could be marked payable, a link handed to a guest, and a webhook
 * accepted, all without a real gateway behind any of it. In production that
 * must surface as an error, not as a plausible-looking success.
 */
export class UnconfiguredPaymentProvider implements PaymentProviderClient {
  readonly name = 'unconfigured';
  readonly live = false;

  async createPayment(_input: CreatePaymentInput): Promise<CreatePaymentResult> {
    return { ok: false, error: 'payments_not_configured' };
  }

  async readStatus(_providerId: string): Promise<PaymentStatusReading> {
    return { ok: false, error: 'payments_not_configured' };
  }

  parseWebhook(_input: WebhookInput): WebhookEvent {
    // ok:false -> the webhook route responds 401. An unconfigured deployment
    // rejecting inbound webhooks is correct; accepting unauthenticated ones
    // and applying them to Payment rows would not be.
    return { ok: false, error: 'payments_not_configured' };
  }
}

/** Build the env-only provider (legacy path, used as the non-production fallback). */
function buildFromEnv(): PaymentProviderClient {
  const choice = (process.env.PAYMENT_PROVIDER || 'mock').toLowerCase();
  if (choice === 'tap') {
    const cfg = readTapConfig();
    if (cfg) return new TapProvider(cfg);
    console.warn(
      '[payments] PAYMENT_PROVIDER=tap but TAP_SECRET_KEY missing — falling back to mock payment provider.',
    );
  }
  return new MockPaymentProvider();
}

export interface ResolvePaymentProviderOptions {
  /**
   * Honour the `payments_enabled` master switch (default true).
   *
   * Pass `false` for operations on payments that ALREADY EXIST — reading a
   * status, handling an inbound webhook, voiding a link. An admin who
   * switches the gateway off still has outstanding Tap charges and webhooks
   * in flight; refusing to resolve a provider for those would leave real
   * money recorded as unpaid. Creating a NEW payment must respect the switch.
   */
  requireEnabled?: boolean;
}

/**
 * Resolve the active payment provider, taking runtime DB settings into
 * account. When an admin has configured + saved Tap credentials in Settings,
 * that wins over env; otherwise falls back to env-based resolution.
 *
 * In production, if nothing resolves to a real gateway, this returns
 * UnconfiguredPaymentProvider (fail loud) instead of the mock provider.
 * Outside production the mock fallback is kept so local dev is unaffected.
 *
 * Not cached — credentials can change at any time from the dashboard.
 */
export async function resolvePaymentProvider(
  opts: ResolvePaymentProviderOptions = {},
): Promise<PaymentProviderClient> {
  const requireEnabled = opts.requireEnabled ?? true;

  try {
    const cfg = await resolvePaymentConfig();
    const usable = cfg.complete && (!requireEnabled || cfg.enabled);
    if (usable && cfg.provider === 'tap' && cfg.tap.secretKey) {
      return new TapProvider({
        secretKey: cfg.tap.secretKey,
        baseUrl: cfg.tap.apiBase,
        mode: cfg.tap.mode,
        merchantId: cfg.tap.merchantId ?? undefined,
        // Env-only by design — a DB-writable "skip webhook signature check"
        // would be a "mark any payment paid" switch. See registry.ts.
        verifyWebhook: (process.env.TAP_WEBHOOK_VERIFY || '').toLowerCase() !== 'off',
      });
    }
  } catch (err) {
    console.warn('[payments] resolvePaymentProvider failed; falling back.', err);
  }

  if (isProductionRuntime()) return new UnconfiguredPaymentProvider();
  return buildFromEnv();
}

/** True when the active provider is NOT a real gateway (mock/unconfigured). */
export async function isMockPayments(): Promise<boolean> {
  return !(await resolvePaymentProvider()).live;
}

/** The active provider's vendor name. */
export async function activePaymentProviderName(): Promise<string> {
  return (await resolvePaymentProvider()).name;
}

/** Snapshot for the status endpoint / UI badge. */
export async function paymentProviderStatus(): Promise<{
  provider: string;
  live: boolean;
  /** true when a real LIVE (sk_live_*) key is in use — real charges. */
  liveKey: boolean;
  source: 'db' | 'env' | 'none';
}> {
  const p = await resolvePaymentProvider();
  let liveKey = false;
  let source: 'db' | 'env' | 'none' = 'none';
  try {
    const cfg = await resolvePaymentConfig();
    liveKey = cfg.liveKey;
    source = cfg.source;
  } catch {
    // Status is advisory — a settings read failure shouldn't 500 the badge.
  }
  return { provider: p.name, live: p.live, liveKey, source };
}
