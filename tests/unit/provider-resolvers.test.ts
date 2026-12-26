import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

// Shared in-memory app_settings backing store (mock prisma) so the settings
// resolvers used by the provider registries work without a database.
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
    },
  },
}));

import * as settings from '@/lib/settings/app-settings';
import {
  resolveWhatsAppProvider,
  resolveEmailProvider,
  getSmsProvider,
  __resetMessageProviderCache,
} from '@/lib/messages/provider';
import { resolveLockProvider, resolveLockProviderLive } from '@/lib/locks/provider';
import { resolveChannelManagerProvider } from '@/lib/channel-manager/provider';

const envSnap = { ...process.env };
beforeEach(() => {
  store.clear();
  settings.__resetSettingsCache();
  Object.assign(process.env, envSnap);
  delete process.env.LOCK_PROVIDER;
  delete process.env.TTLOCK_CLIENT_ID;
  delete process.env.TTLOCK_CLIENT_SECRET;
  delete process.env.TTLOCK_USERNAME;
  delete process.env.TTLOCK_PASSWORD;
  delete process.env.MESSAGE_EMAIL_PROVIDER;
  delete process.env.RESEND_API_KEY;
  delete process.env.MESSAGE_FROM_EMAIL;
  delete process.env.OTP_FROM_EMAIL;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASSWORD;
  delete process.env.SMTP_SECURE;
  delete process.env.SETTINGS_ENCRYPTION_KEY;
  delete process.env.DATABASE_URL;
});

describe('resolveWhatsAppProvider (Phase 2b, DB-aware)', () => {
  it('falls back to the mock provider when nothing is configured', async () => {
    const p = await resolveWhatsAppProvider();
    expect(p.live).toBe(false);
    expect(p.name).toBe('mock');
  });

  it('returns the Meta Cloud provider when enabled + complete', async () => {
    await settings.setWhatsAppConfig(
      { enabled: true, provider: 'meta_cloud', metaPhoneNumberId: '123', metaAccessToken: 'tok' },
      'admin',
    );
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('meta_cloud');
    expect(p.live).toBe(true);
  });

  it('returns Twilio when selected + complete', async () => {
    await settings.setWhatsAppConfig(
      { enabled: true, provider: 'twilio', twilioAccountSid: 'AC', twilioAuthToken: 't', twilioFromNumber: '+1' },
      'admin',
    );
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('twilio');
  });

  it('does NOT go live when enabled but incomplete', async () => {
    await settings.setWhatsAppConfig({ enabled: true, provider: 'meta_cloud', metaPhoneNumberId: '123' }, 'admin');
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('mock');
  });

  it('returns WaslaTech when selected + complete (DB-configured, no server env access needed)', async () => {
    await settings.setWhatsAppConfig(
      { enabled: true, provider: 'waslatech', waslatechDeviceId: 'dev1', waslatechDeviceToken: 'tok1' },
      'admin',
    );
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('waslatech');
    expect(p.live).toBe(true);
  });

  it('WaslaTech does NOT go live when enabled but missing the device token', async () => {
    await settings.setWhatsAppConfig(
      { enabled: true, provider: 'waslatech', waslatechDeviceId: 'dev1' },
      'admin',
    );
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('mock');
  });
});

describe('resolveLockProvider (Phase 2c, DB-aware)', () => {
  it('falls back to the mock lock provider by default', async () => {
    const p = await resolveLockProvider();
    expect(p.live).toBe(false);
    expect(p.name).not.toBe('ttlock');
    expect(await resolveLockProviderLive()).toBe(false);
  });

  it('returns the live TTLock provider when enabled + complete', async () => {
    await settings.setTtlockConfig(
      { enabled: true, clientId: 'c', clientSecret: 's', username: 'u', password: 'p' },
      'admin',
    );
    const p = await resolveLockProvider();
    expect(p.name).toBe('ttlock');
    expect(p.live).toBe(true);
    expect(await resolveLockProviderLive()).toBe(true);
  });

  it('stays on mock when TTLock creds are incomplete even if enabled', async () => {
    await settings.setTtlockConfig({ enabled: true, clientId: 'c' }, 'admin');
    const p = await resolveLockProvider();
    expect(p.name).not.toBe('ttlock');
    expect(p.live).toBe(false);
  });

  it('stays on mock when complete but not enabled', async () => {
    await settings.setTtlockConfig(
      { enabled: false, clientId: 'c', clientSecret: 's', username: 'u', password: 'p' },
      'admin',
    );
    const p = await resolveLockProvider();
    expect(p.live).toBe(false);
  });
});

describe('resolveChannelManagerProvider (Phase 2a, DB-aware)', () => {
  it('resolves without throwing and returns a provider', async () => {
    const p = await resolveChannelManagerProvider();
    expect(p).toBeTruthy();
    expect(typeof p.live).toBe('boolean');
  });

  it('activates when Channex is enabled + complete', async () => {
    await settings.setChannexConfig(
      { enabled: true, baseUrl: 'https://api.channex.io/v1', apiKey: 'k' },
      'admin',
    );
    const p = await resolveChannelManagerProvider();
    expect(p.live).toBe(true);
  });
});

describe('resolveEmailProvider (fail-loud in production)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('outside production, falls back to the mock provider when nothing is configured', async () => {
    const p = await resolveEmailProvider();
    expect(p.name).toBe('mock');
    expect(p.live).toBe(false);
    await expect(p.send({ to: 'a@b.com', body: 'hi' })).resolves.toMatchObject({ ok: true });
  });

  it('THE REGRESSION GUARD — in production, an unconfigured provider fails loudly instead of mocking', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const p = await resolveEmailProvider();
    expect(p.name).not.toBe('mock');
    expect(p.live).toBe(false);
    const result = await p.send({ to: 'a@b.com', body: 'hi' });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('email_not_configured');
  });

  it('in production, a complete DB-backed Resend config is used and reports live', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    // resendApiKey is a secret-typed setting (see registry.ts) — writing a
    // secret needs an encryption key (see secret-box.ts), which is either an
    // explicit SETTINGS_ENCRYPTION_KEY or one derived from DATABASE_URL.
    // Neither is set by this file's beforeEach, so stub one explicitly here
    // (app-settings.test.ts covers the DATABASE_URL-derivation path, and the
    // "neither is set" EncryptionUnavailableError guard, in isolation).
    vi.stubEnv('SETTINGS_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
    await settings.setEmailConfig({ provider: 'resend', resendApiKey: 're_key' }, 'admin');
    const p = await resolveEmailProvider();
    expect(p.name).toBe('resend');
    expect(p.live).toBe(true);
  });

  it('in production, an incomplete DB config still fails loudly (does not fall back to mock)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await settings.setEmailConfig({ provider: 'smtp', smtpHost: 'h' }, 'admin'); // missing user/password
    const p = await resolveEmailProvider();
    expect(p.name).not.toBe('mock');
    const result = await p.send({ to: 'a@b.com', body: 'hi' });
    expect(result.ok).toBe(false);
  });
});

describe('SMS provider (fail-loud in production)', () => {
  beforeEach(() => {
    delete process.env.MESSAGE_SMS_PROVIDER;
    delete process.env.OURSMS_API_KEY;
    delete process.env.OURSMS_SENDER_ID;
    __resetMessageProviderCache();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    __resetMessageProviderCache();
  });

  it('outside production, an unconfigured SMS setup falls back to the mock provider', async () => {
    const p = getSmsProvider();
    expect(p.name).toBe('mock');
    await expect(p.send({ to: '+966500000000', body: 'hi' })).resolves.toMatchObject({ ok: true });
  });

  it('THE REGRESSION GUARD — in production, an unconfigured SMS setup fails loudly instead of silently mocking (this was the actual bug: an enabled automation + a real booking + nothing sent, with every log line still saying "ok")', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    __resetMessageProviderCache();
    const p = getSmsProvider();
    expect(p.name).not.toBe('mock');
    expect(p.live).toBe(false);
    const result = await p.send({ to: '+966500000000', body: 'hi' });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('sms_not_configured');
  });

  it('in production, a real MESSAGE_SMS_PROVIDER=oursms config with complete credentials still goes live', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MESSAGE_SMS_PROVIDER', 'oursms');
    vi.stubEnv('OURSMS_API_KEY', 'key');
    vi.stubEnv('OURSMS_SENDER_ID', 'VIORA');
    __resetMessageProviderCache();
    const p = getSmsProvider();
    expect(p.name).toBe('oursms');
    expect(p.live).toBe(true);
  });

  it('in production, oursms selected but incomplete creds still fails loudly (not mock)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MESSAGE_SMS_PROVIDER', 'oursms');
    vi.stubEnv('OURSMS_API_KEY', 'key'); // missing OURSMS_SENDER_ID
    __resetMessageProviderCache();
    const p = getSmsProvider();
    expect(p.name).not.toBe('mock');
    expect(p.name).not.toBe('oursms');
    const result = await p.send({ to: '+966500000000', body: 'hi' });
    expect(result.ok).toBe(false);
  });
});

describe('WhatsApp provider — env fallback tail (fail-loud in production)', () => {
  // resolveWhatsAppProvider() already has its OWN "DB-configured Meta/
  // Twilio/360dialog" describe block above; these cover what happens once
  // that chain falls through to the env-based wwebjs/waslatech/mock tail
  // (buildWhatsApp) — the exact path a client hit: an enabled
  // "booking_confirmed" WhatsApp template logged as sent while nothing
  // reached the guest, because WASLATECH_* wasn't set on that deployment.
  beforeEach(() => {
    delete process.env.MESSAGE_WHATSAPP_PROVIDER;
    delete process.env.WASLATECH_DEVICE_ID;
    delete process.env.WASLATECH_DEVICE_TOKEN;
    delete process.env.WHATSAPP_SERVICE_URL;
    __resetMessageProviderCache();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    __resetMessageProviderCache();
  });

  it('outside production, an unconfigured WhatsApp setup falls back to the mock provider', async () => {
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('mock');
    await expect(p.send({ to: '+966500000000', body: 'hi' })).resolves.toMatchObject({ ok: true });
  });

  it('THE REGRESSION GUARD — in production, an unconfigured WhatsApp setup fails loudly instead of silently mocking', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    __resetMessageProviderCache();
    const p = await resolveWhatsAppProvider();
    expect(p.name).not.toBe('mock');
    expect(p.live).toBe(false);
    const result = await p.send({ to: '+966500000000', body: 'hi' });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('whatsapp_not_configured');
  });

  it('in production, a real MESSAGE_WHATSAPP_PROVIDER=waslatech env config with complete credentials still goes live', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MESSAGE_WHATSAPP_PROVIDER', 'waslatech');
    vi.stubEnv('WASLATECH_DEVICE_ID', 'dev1');
    vi.stubEnv('WASLATECH_DEVICE_TOKEN', 'tok1');
    __resetMessageProviderCache();
    const p = await resolveWhatsAppProvider();
    expect(p.name).toBe('waslatech');
    expect(p.live).toBe(true);
  });

  it('in production, waslatech selected but incomplete creds still fails loudly (not mock)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MESSAGE_WHATSAPP_PROVIDER', 'waslatech');
    vi.stubEnv('WASLATECH_DEVICE_ID', 'dev1'); // missing WASLATECH_DEVICE_TOKEN
    __resetMessageProviderCache();
    const p = await resolveWhatsAppProvider();
    expect(p.name).not.toBe('mock');
    expect(p.name).not.toBe('waslatech');
    const result = await p.send({ to: '+966500000000', body: 'hi' });
    expect(result.ok).toBe(false);
  });
});
