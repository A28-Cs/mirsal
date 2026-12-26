// VIORA — resolvePaymentProvider: DB settings > env, fail-loud in production.
//
// Payments were the last live-money integration with NO admin-configurable
// path AND a process-lifetime memo (a credential change needed a restart).
// These cover the replacement: DB-backed config that beats env, a master
// switch that new payments respect but in-flight charges don't, and a
// production fallback that fails loudly instead of silently mocking.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

const store = new Map<string, string>();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    appSetting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
        const v = store.get(where.key);
        return v === undefined ? null : { key: where.key, value: v };
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { key: string };
          create?: { value?: string };
          update?: { value?: string };
        }) => {
          store.set(where.key, (update?.value ?? create?.value) as string);
          return { key: where.key, value: store.get(where.key) };
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => {
        const existed = store.delete(where.key);
        return { count: existed ? 1 : 0 };
      }),
    },
  },
}));

import * as settings from '@/lib/settings/app-settings';
import { resolvePaymentProvider, isMockPayments, paymentProviderStatus } from '@/lib/payments/provider';

const envSnap = { ...process.env };

beforeEach(() => {
  store.clear();
  settings.__resetSettingsCache();
  Object.assign(process.env, envSnap);
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.TAP_SECRET_KEY;
  delete process.env.TAP_MODE;
  delete process.env.TAP_API_BASE;
  delete process.env.TAP_MERCHANT_ID;
  delete process.env.SETTINGS_ENCRYPTION_KEY;
  delete process.env.DATABASE_URL;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Secret-typed writes need an encryption key available (see secret-box.ts). */
function withEncryptionKey() {
  process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
}

describe('resolvePaymentConfig — DB over env', () => {
  it('reports source=none and incomplete when nothing is set', async () => {
    const cfg = await settings.resolvePaymentConfig();
    expect(cfg.provider).toBeNull();
    expect(cfg.complete).toBe(false);
    expect(cfg.enabled).toBe(false);
    expect(cfg.source).toBe('none');
  });

  it('falls back to the legacy env vars when no DB override exists', async () => {
    process.env.PAYMENT_PROVIDER = 'tap';
    process.env.TAP_SECRET_KEY = 'sk_test_env';
    const cfg = await settings.resolvePaymentConfig();
    expect(cfg.provider).toBe('tap');
    expect(cfg.tap.secretKey).toBe('sk_test_env');
    expect(cfg.complete).toBe(true);
    // env-selector parity with Channex: PAYMENT_PROVIDER=tap implies enabled,
    // so an existing env-only deployment does NOT go dark on first deploy.
    expect(cfg.enabled).toBe(true);
    expect(cfg.source).toBe('env');
  });

  it('THE PRECEDENCE PROOF — a DB key beats a CONFLICTING env key', async () => {
    withEncryptionKey();
    process.env.PAYMENT_PROVIDER = 'tap';
    process.env.TAP_SECRET_KEY = 'sk_test_FROM_ENV';
    await settings.setPaymentConfig({ provider: 'tap', tapSecretKey: 'sk_test_FROM_DB' }, 'admin');

    const cfg = await settings.resolvePaymentConfig();
    expect(cfg.tap.secretKey).toBe('sk_test_FROM_DB');
    expect(cfg.source).toBe('db');
  });

  it('flags a live key (sk_live_) distinctly from a sandbox key', async () => {
    withEncryptionKey();
    await settings.setPaymentConfig({ provider: 'tap', tapSecretKey: 'sk_test_x' }, 'admin');
    expect((await settings.resolvePaymentConfig()).liveKey).toBe(false);

    await settings.setPaymentConfig({ tapSecretKey: 'sk_live_x' }, 'admin');
    expect((await settings.resolvePaymentConfig()).liveKey).toBe(true);
  });

  it('defaults mode to charge and trims a trailing slash off the api base', async () => {
    await settings.setPaymentConfig(
      { provider: 'tap', tapApiBase: 'https://api.tap.company/v2/' },
      'admin',
    );
    const cfg = await settings.resolvePaymentConfig();
    expect(cfg.tap.mode).toBe('charge');
    expect(cfg.tap.apiBase).toBe('https://api.tap.company/v2');
  });

  it('setPaymentConfig only writes provided fields (preserves the stored key)', async () => {
    withEncryptionKey();
    await settings.setPaymentConfig({ provider: 'tap', tapSecretKey: 'sk_test_keep' }, 'admin');
    await settings.setPaymentConfig({ tapMerchantId: 'm_1' }, 'admin'); // no secret
    const cfg = await settings.resolvePaymentConfig();
    expect(cfg.tap.secretKey).toBe('sk_test_keep');
    expect(cfg.tap.merchantId).toBe('m_1');
  });

  it('reset restores a field to its env value', async () => {
    withEncryptionKey();
    process.env.PAYMENT_PROVIDER = 'tap';
    process.env.TAP_SECRET_KEY = 'sk_test_env';
    await settings.setPaymentConfig({ provider: 'tap', tapSecretKey: 'sk_test_db' }, 'admin');
    expect((await settings.resolvePaymentConfig()).tap.secretKey).toBe('sk_test_db');

    await settings.setPaymentConfig({ reset: ['tapSecretKey'] }, 'admin');
    expect((await settings.resolvePaymentConfig()).tap.secretKey).toBe('sk_test_env');
  });
});

describe('resolvePaymentProvider — master switch semantics', () => {
  it('returns the live Tap provider when enabled + complete', async () => {
    withEncryptionKey();
    await settings.setPaymentConfig(
      { enabled: true, provider: 'tap', tapSecretKey: 'sk_test_x' },
      'admin',
    );
    const p = await resolvePaymentProvider();
    expect(p.name).toBe('tap');
    expect(p.live).toBe(true);
  });

  it('does NOT go live when enabled but incomplete (no key)', async () => {
    await settings.setPaymentConfig({ enabled: true, provider: 'tap' }, 'admin');
    const p = await resolvePaymentProvider();
    expect(p.live).toBe(false);
  });

  it('a NEW payment respects the master switch — disabled means no live gateway', async () => {
    withEncryptionKey();
    await settings.setPaymentConfig(
      { enabled: false, provider: 'tap', tapSecretKey: 'sk_test_x' },
      'admin',
    );
    const p = await resolvePaymentProvider(); // requireEnabled defaults to true
    expect(p.live).toBe(false);
  });

  it('THE WEBHOOK REGRESSION GUARD — requireEnabled:false still resolves Tap when disabled-but-configured', async () => {
    withEncryptionKey();
    await settings.setPaymentConfig(
      { enabled: false, provider: 'tap', tapSecretKey: 'sk_test_x' },
      'admin',
    );
    // An admin switching payments off does not recall charges already in
    // flight. Refusing to resolve here would mean a guest pays and we never
    // mark it paid — real money recorded as unpaid.
    const p = await resolvePaymentProvider({ requireEnabled: false });
    expect(p.name).toBe('tap');
    expect(p.live).toBe(true);
  });
});

describe('resolvePaymentProvider — fail loud in production', () => {
  it('outside production, falls back to the mock provider when nothing is configured', async () => {
    const p = await resolvePaymentProvider();
    expect(p.name).toBe('mock');
    expect(p.live).toBe(false);
    expect(await isMockPayments()).toBe(true);
  });

  it('THE REGRESSION GUARD — in production, an unconfigured gateway fails loudly instead of mocking', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const p = await resolvePaymentProvider();
    expect(p.name).not.toBe('mock');
    expect(p.live).toBe(false);

    const created = await p.createPayment({ amount: 1000, currency: 'SAR', description: 'x' });
    expect(created.ok).toBe(false);
    expect(created.error).toBe('payments_not_configured');
  });

  it('in production, an unconfigured gateway REJECTS webhooks rather than accepting them unauthenticated', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const p = await resolvePaymentProvider({ requireEnabled: false });
    const event = p.parseWebhook({
      body: { id: 'chg_1', status: 'CAPTURED' },
      headers: new Headers(),
      url: new URL('https://example.com/api/payments/webhook'),
    });
    // ok:false -> the route responds 401. Accepting an unsigned webhook on an
    // unconfigured deployment would let anyone mark any payment as paid.
    expect(event.ok).toBe(false);
    expect(event.error).toBe('payments_not_configured');
  });

  it('in production, a complete DB-backed Tap config is used and reports live', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SETTINGS_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
    await settings.setPaymentConfig(
      { enabled: true, provider: 'tap', tapSecretKey: 'sk_live_real' },
      'admin',
    );
    const p = await resolvePaymentProvider();
    expect(p.name).toBe('tap');
    expect(p.live).toBe(true);

    const status = await paymentProviderStatus();
    expect(status.liveKey).toBe(true);
    expect(status.source).toBe('db');
  });
});

describe('no process-lifetime caching', () => {
  it('a credential change takes effect without a restart', async () => {
    withEncryptionKey();
    // Starts unconfigured -> mock.
    expect((await resolvePaymentProvider()).live).toBe(false);

    // Admin saves credentials from the dashboard...
    await settings.setPaymentConfig(
      { enabled: true, provider: 'tap', tapSecretKey: 'sk_test_x' },
      'admin',
    );

    // ...and the very next resolution is live. The old implementation
    // memoised the provider for the whole process lifetime, so this would
    // have kept returning the mock until a redeploy.
    expect((await resolvePaymentProvider()).live).toBe(true);
  });
});
