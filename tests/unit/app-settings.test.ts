import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

// ---------------------------------------------------------------------------
// Mock the Prisma client BEFORE importing the module under test. app-settings
// reads/writes the `appSetting` table via getSetting/setSetting; we back it
// with an in-memory map so the resolvers can be exercised without a database.
// ---------------------------------------------------------------------------
const store = new Map<string, string>();

// Tracks updatedAt/updatedBy alongside the raw value so describeSettings()
// (which reads updatedBy/updatedAt off the row) can be exercised too.
const meta = new Map<string, { updatedBy: string | null; updatedAt: Date }>();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    appSetting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
        const v = store.get(where.key);
        if (v === undefined) return null;
        const m = meta.get(where.key);
        return { key: where.key, value: v, updatedBy: m?.updatedBy ?? null, updatedAt: m?.updatedAt ?? new Date() };
      }),
      findMany: vi.fn(async ({ where }: { where?: { key?: { in: string[] } } } = {}) => {
        const keys = where?.key?.in;
        const entries = [...store.entries()].filter(([k]) => !keys || keys.includes(k));
        return entries.map(([k, v]) => {
          const m = meta.get(k);
          return { key: k, value: v, updatedBy: m?.updatedBy ?? null, updatedAt: m?.updatedAt ?? new Date() };
        });
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { key: string };
          create?: { value?: string; updatedBy?: string | null };
          update?: { value?: string; updatedBy?: string | null };
        }) => {
          store.set(where.key, (update?.value ?? create?.value) as string);
          meta.set(where.key, { updatedBy: (update?.updatedBy ?? create?.updatedBy) ?? null, updatedAt: new Date() });
          return { key: where.key, value: store.get(where.key) };
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => {
        const existed = store.delete(where.key);
        meta.delete(where.key);
        return { count: existed ? 1 : 0 };
      }),
    },
  },
}));

import * as settings from '@/lib/settings/app-settings';
import { SETTING_SPECS } from '@/lib/settings/registry';

const ENV_SNAPSHOT = { ...process.env };

beforeEach(() => {
  store.clear();
  meta.clear();
  settings.__resetSettingsCache();
  vi.useRealTimers();
  // Reset env to a clean slate for deterministic resolution.
  for (const k of Object.keys(process.env)) {
    if (!(k in ENV_SNAPSHOT)) delete process.env[k];
  }
  Object.assign(process.env, ENV_SNAPSHOT);
  delete process.env.CHANNEX_API_URL;
  delete process.env.CHANNEX_API_KEY;
  delete process.env.CHANNEX_PROPERTY_ID;
  delete process.env.CHANNEL_MANAGER_PROVIDER;
  delete process.env.WHATSAPP_META_PHONE_ID;
  delete process.env.WHATSAPP_META_TOKEN;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_WHATSAPP_FROM;
  delete process.env.DIALOG360_API_KEY;
  delete process.env.TTLOCK_CLIENT_ID;
  delete process.env.TTLOCK_CLIENT_SECRET;
  delete process.env.TTLOCK_USERNAME;
  delete process.env.TTLOCK_PASSWORD;
  delete process.env.TTLOCK_API_BASE;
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
  // Secrets are encrypted with an explicit SETTINGS_ENCRYPTION_KEY, or else a
  // key derived from DATABASE_URL (see secret-box.ts) — both must be under
  // test control so "no key available" cases stay deterministic regardless
  // of what the shell's ambient environment happens to carry.
  delete process.env.DATABASE_URL;
});

// Bypass the 5s getSetting cache by using unique keys is impossible (fixed
// keys), so we wait out the cache with a tiny helper when needed. The cache is
// keyed with Date.now(); since tests are fast we clear via fresh module state
// is not available — instead we ensure each assertion reads AFTER a write,
// and writes update the cache immediately (setSetting caches the new value).

describe('OTP dev mode (Phase 2 infra)', () => {
  it('defaults to off (fail-closed) when OTP_DEV_MODE is unset', async () => {
    delete process.env.OTP_DEV_MODE;
    expect(await settings.isOtpDevMode()).toBe(false);
  });

  it('turns on only with an explicit OTP_DEV_MODE=true', async () => {
    process.env.OTP_DEV_MODE = 'true';
    expect(await settings.isOtpDevMode()).toBe(true);
  });

  it('DB override wins over env (outside production)', async () => {
    await settings.setOtpDevMode(false, 'tester');
    expect(await settings.isOtpDevMode()).toBe(false);
    await settings.setOtpDevMode(true, 'tester');
    expect(await settings.isOtpDevMode()).toBe(true);
  });

  describe('production hard lock', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('is always off in production, even with OTP_DEV_MODE=true', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      process.env.OTP_DEV_MODE = 'true';
      expect(await settings.isOtpDevMode()).toBe(false);
      expect(settings.otpDevModeEnvDefault()).toBe(false);
    });

    it('is always off in production, even with a stale DB override of true', async () => {
      // Simulate the exact incident: an admin toggle left a `true` row behind
      // before the runtime was production, or the row was written directly.
      await settings.setOtpDevMode(true, 'tester');
      vi.stubEnv('NODE_ENV', 'production');
      expect(await settings.isOtpDevMode()).toBe(false);
    });
  });
});

describe('resolveChannexConfig (Phase 2a)', () => {
  it('reports source=none and disabled when nothing is set', async () => {
    const cfg = await settings.resolveChannexConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.complete).toBe(false);
    expect(cfg.source).toBe('none');
  });

  it('DB override sets baseUrl/apiKey and marks complete', async () => {
    await settings.setChannexConfig(
      { enabled: true, baseUrl: 'https://api.channex.io/v1/', apiKey: 'secret-key', propertyId: 'prop-9' },
      'admin',
    );
    const cfg = await settings.resolveChannexConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.baseUrl).toBe('https://api.channex.io/v1'); // trailing slash trimmed
    expect(cfg.apiKey).toBe('secret-key');
    expect(cfg.propertyId).toBe('prop-9');
    expect(cfg.complete).toBe(true);
    expect(cfg.source).toBe('db');
  });

  it('setChannexConfig only writes provided fields (preserves secret)', async () => {
    await settings.setChannexConfig({ baseUrl: 'https://a.io', apiKey: 'k1' }, 'admin');
    // Update ONLY the url; the apiKey must survive.
    await settings.setChannexConfig({ baseUrl: 'https://b.io' }, 'admin');
    const cfg = await settings.resolveChannexConfig();
    expect(cfg.baseUrl).toBe('https://b.io');
    expect(cfg.apiKey).toBe('k1');
  });

  it('enabled=false DB override disables even with complete creds', async () => {
    await settings.setChannexConfig({ enabled: false, baseUrl: 'https://a.io', apiKey: 'k' }, 'admin');
    const cfg = await settings.resolveChannexConfig();
    expect(cfg.complete).toBe(true);
    expect(cfg.enabled).toBe(false);
  });
});

describe('resolveWhatsAppConfig (Phase 2b)', () => {
  it('is incomplete with no provider selected', async () => {
    const cfg = await settings.resolveWhatsAppConfig();
    expect(cfg.provider).toBeNull();
    expect(cfg.complete).toBe(false);
    expect(cfg.enabled).toBe(false);
  });

  it('meta_cloud is complete only with phone id + token', async () => {
    await settings.setWhatsAppConfig({ provider: 'meta_cloud', metaPhoneNumberId: '123' }, 'admin');
    let cfg = await settings.resolveWhatsAppConfig();
    expect(cfg.provider).toBe('meta_cloud');
    expect(cfg.complete).toBe(false); // token missing
    await settings.setWhatsAppConfig({ metaAccessToken: 'EAAG-token' }, 'admin');
    cfg = await settings.resolveWhatsAppConfig();
    expect(cfg.complete).toBe(true);
    expect(cfg.meta.phoneNumberId).toBe('123');
  });

  it('twilio needs sid + token + from', async () => {
    await settings.setWhatsAppConfig(
      { provider: 'twilio', twilioAccountSid: 'AC1', twilioAuthToken: 'tok', twilioFromNumber: 'whatsapp:+1' },
      'admin',
    );
    const cfg = await settings.resolveWhatsAppConfig();
    expect(cfg.complete).toBe(true);
    expect(cfg.twilio.accountSid).toBe('AC1');
  });

  it('dialog360 needs only the api key', async () => {
    await settings.setWhatsAppConfig({ provider: 'dialog360', dialog360ApiKey: 'd360' }, 'admin');
    const cfg = await settings.resolveWhatsAppConfig();
    expect(cfg.complete).toBe(true);
  });

  it('enabled toggle persists', async () => {
    await settings.setWhatsAppConfig({ provider: 'dialog360', dialog360ApiKey: 'd360', enabled: true }, 'admin');
    const cfg = await settings.resolveWhatsAppConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.complete).toBe(true);
  });
});

describe('resolveTtlockConfig (Phase 2c)', () => {
  it('is incomplete / disabled by default', async () => {
    const cfg = await settings.resolveTtlockConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.complete).toBe(false);
    expect(cfg.config).toBeNull();
    expect(cfg.apiBase).toBe('https://euapi.ttlock.com');
    expect(cfg.source).toBe('none');
  });

  it('becomes complete with all creds and hashes the password (md5)', async () => {
    await settings.setTtlockConfig(
      { clientId: 'cid', clientSecret: 'csecret', username: 'user@x.com', password: 'plainpass' },
      'admin',
    );
    const cfg = await settings.resolveTtlockConfig();
    expect(cfg.complete).toBe(true);
    expect(cfg.clientId).toBe('cid');
    // Password must be stored md5-hashed (32 hex), never plaintext.
    expect(cfg.passwordMd5).toMatch(/^[a-f0-9]{32}$/);
    expect(cfg.passwordMd5).not.toBe('plainpass');
    expect(cfg.config).not.toBeNull();
    expect(cfg.config?.passwordMd5).toBe(cfg.passwordMd5);
    expect(cfg.source).toBe('db');
  });

  it('builds a usable TtlockConfig only when active', async () => {
    await settings.setTtlockConfig(
      { enabled: true, clientId: 'c', clientSecret: 's', username: 'u', password: 'p', apiBase: 'https://euapi.ttlock.com/' },
      'admin',
    );
    const cfg = await settings.resolveTtlockConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.config?.apiBase).toBe('https://euapi.ttlock.com'); // trailing slash trimmed
  });

  it('preserves the stored password when a later update omits it', async () => {
    await settings.setTtlockConfig({ clientId: 'c', clientSecret: 's', username: 'u', password: 'secretpw' }, 'admin');
    const first = await settings.resolveTtlockConfig();
    await settings.setTtlockConfig({ username: 'newuser' }, 'admin'); // no password
    const cfg = await settings.resolveTtlockConfig();
    expect(cfg.username).toBe('newuser');
    expect(cfg.passwordMd5).toBe(first.passwordMd5);
  });

  it('accepts an already-md5 password without re-hashing', async () => {
    const alreadyHashed = 'a'.repeat(32);
    await settings.setTtlockConfig(
      { clientId: 'c', clientSecret: 's', username: 'u', password: alreadyHashed },
      'admin',
    );
    const cfg = await settings.resolveTtlockConfig();
    expect(cfg.passwordMd5).toBe(alreadyHashed);
  });
});

describe('resolveEmailConfig (outbound email)', () => {
  it('reports source=none and incomplete when nothing is set', async () => {
    const cfg = await settings.resolveEmailConfig();
    expect(cfg.provider).toBeNull();
    expect(cfg.complete).toBe(false);
    expect(cfg.source).toBe('none');
  });

  it('falls back to legacy env vars when no DB override exists', async () => {
    process.env.MESSAGE_EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_env_key';
    const cfg = await settings.resolveEmailConfig();
    expect(cfg.provider).toBe('resend');
    expect(cfg.resend.apiKey).toBe('re_env_key');
    expect(cfg.complete).toBe(true);
    expect(cfg.source).toBe('env');
  });

  it('DB override wins over env and marks complete for resend', async () => {
    process.env.MESSAGE_EMAIL_PROVIDER = 'smtp'; // env says smtp...
    await settings.setEmailConfig({ provider: 'resend', resendApiKey: 're_db_key' }, 'admin'); // ...DB says resend
    const cfg = await settings.resolveEmailConfig();
    expect(cfg.provider).toBe('resend');
    expect(cfg.resend.apiKey).toBe('re_db_key');
    expect(cfg.complete).toBe(true);
    expect(cfg.source).toBe('db');
  });

  it('smtp is incomplete until host, user and password are all set', async () => {
    await settings.setEmailConfig({ provider: 'smtp', smtpHost: 'smtp.example.com' }, 'admin');
    let cfg = await settings.resolveEmailConfig();
    expect(cfg.complete).toBe(false);

    await settings.setEmailConfig({ smtpUser: 'user@example.com', smtpPassword: 'pw' }, 'admin');
    cfg = await settings.resolveEmailConfig();
    expect(cfg.complete).toBe(true);
    expect(cfg.smtp.host).toBe('smtp.example.com');
  });

  it('defaults smtp port to 587 and infers secure=true on port 465', async () => {
    await settings.setEmailConfig(
      { provider: 'smtp', smtpHost: 'h', smtpUser: 'u', smtpPassword: 'p', smtpPort: 465 },
      'admin',
    );
    const cfg = await settings.resolveEmailConfig();
    expect(cfg.smtp.port).toBe(465);
    expect(cfg.smtp.secure).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// registry.ts <-> SETTING_KEYS consistency
// ---------------------------------------------------------------------------

describe('SETTING_SPECS stays in sync with SETTING_KEYS', () => {
  // registry.ts deliberately duplicates the key strings as literals (to avoid
  // a circular import — see the comment at the top of registry.ts). This test
  // is what keeps that duplication from silently drifting.
  it('every SETTING_KEYS value has a matching SETTING_SPECS entry', () => {
    for (const key of Object.values(settings.SETTING_KEYS)) {
      expect(SETTING_SPECS[key], `missing SETTING_SPECS entry for "${key}"`).toBeDefined();
      expect(SETTING_SPECS[key].key).toBe(key);
    }
  });

  it('every SETTING_SPECS entry corresponds to a real SETTING_KEYS value', () => {
    const known = new Set<string>(Object.values(settings.SETTING_KEYS));
    for (const key of Object.keys(SETTING_SPECS)) {
      expect(known.has(key), `SETTING_SPECS has an orphaned key "${key}"`).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Encryption at rest for secret-typed settings (Phase 1)
// ---------------------------------------------------------------------------

describe('secret encryption in getSetting/setSetting', () => {
  const KEY_A = randomBytes(32).toString('base64');
  const KEY_B = randomBytes(32).toString('base64');

  it('stores a secret-typed value sealed (ciphertext), not plaintext', async () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    await settings.setSetting(settings.SETTING_KEYS.emailSmtpPassword, 'super-secret-pw', 'admin');

    expect(store.get(settings.SETTING_KEYS.emailSmtpPassword)).toMatch(/^v1:/);
    expect(store.get(settings.SETTING_KEYS.emailSmtpPassword)).not.toContain('super-secret-pw');
  });

  it('getSetting transparently decrypts a sealed secret back to plaintext', async () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    await settings.setSetting(settings.SETTING_KEYS.emailSmtpPassword, 'super-secret-pw', 'admin');
    settings.__resetSettingsCache(); // force a fresh DB read, not the write-through cache
    expect(await settings.getSetting(settings.SETTING_KEYS.emailSmtpPassword)).toBe('super-secret-pw');
  });

  it('does NOT encrypt non-secret keys even when a key is configured', async () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    await settings.setSetting(settings.SETTING_KEYS.emailSmtpHost, 'smtp.example.com', 'admin');
    expect(store.get(settings.SETTING_KEYS.emailSmtpHost)).toBe('smtp.example.com');
  });

  it('outside production, stores a secret as plaintext when no key is configured (dev convenience)', async () => {
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    await settings.setSetting(settings.SETTING_KEYS.emailSmtpPassword, 'dev-pw', 'admin');
    expect(store.get(settings.SETTING_KEYS.emailSmtpPassword)).toBe('dev-pw');
    settings.__resetSettingsCache();
    expect(await settings.getSetting(settings.SETTING_KEYS.emailSmtpPassword)).toBe('dev-pw');
  });

  it('in production, refuses to write a secret with no key available (no explicit key, no DATABASE_URL)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    delete process.env.DATABASE_URL;
    await expect(
      settings.setSetting(settings.SETTING_KEYS.emailSmtpPassword, 'live-pw', 'admin'),
    ).rejects.toThrow(settings.EncryptionUnavailableError);
    vi.unstubAllEnvs();
  });

  it('in production, a secret write succeeds with NO explicit key — the key derived from DATABASE_URL is enough', async () => {
    // This is the case that matters most in practice: a deployment an admin
    // can only reach through its own dashboard (no shell/SSH access) can
    // still save a working secret, because DATABASE_URL was already required
    // for the app to run at all — no extra setup needed on that server.
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    process.env.DATABASE_URL = 'postgresql://user:pw@host:5432/db';

    await settings.setSetting(settings.SETTING_KEYS.emailSmtpPassword, 'live-pw', 'admin');
    expect(store.get(settings.SETTING_KEYS.emailSmtpPassword)).toMatch(/^v1:/);

    settings.__resetSettingsCache();
    expect(await settings.getSetting(settings.SETTING_KEYS.emailSmtpPassword)).toBe('live-pw');
    vi.unstubAllEnvs();
  });

  it('a pre-existing legacy plaintext row keeps working after encryption is enabled', async () => {
    // Simulate a row written before SETTINGS_ENCRYPTION_KEY existed.
    store.set(settings.SETTING_KEYS.emailSmtpPassword, 'legacy-plaintext-pw');
    settings.__resetSettingsCache();

    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    expect(await settings.getSetting(settings.SETTING_KEYS.emailSmtpPassword)).toBe('legacy-plaintext-pw');
  });

  it('decrypt failure (wrong/rotated key) resolves to null WITHOUT masquerading as "unset"', async () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    await settings.setSetting(settings.SETTING_KEYS.emailSmtpPassword, 'super-secret-pw', 'admin');
    settings.__resetSettingsCache();

    process.env.SETTINGS_ENCRYPTION_KEY = KEY_B; // key rotated/mismatched
    expect(await settings.getSetting(settings.SETTING_KEYS.emailSmtpPassword)).toBeNull();

    // The distinguishing signal lives in describeSettings(), not getSetting().
    const diag = (await settings.describeSettings()).find(
      (d) => d.key === settings.SETTING_KEYS.emailSmtpPassword,
    );
    expect(diag?.decryptError).toBe(true);
    // Critically: still reported as coming from the DB, never "unset" — an
    // unreadable row is not the same thing as a missing one.
    expect(diag?.source).toBe('db');
  });
});

// ---------------------------------------------------------------------------
// clearSetting / clearSettings — the generic "reset to env" capability
// ---------------------------------------------------------------------------

describe('clearSetting / clearSettings', () => {
  it('deletes a DB override so the resolver falls back to env', async () => {
    await settings.setChannexConfig({ baseUrl: 'https://db.example.com', apiKey: 'db-key' }, 'admin');
    expect((await settings.resolveChannexConfig()).baseUrl).toBe('https://db.example.com');

    await settings.clearSetting(settings.SETTING_KEYS.channexApiUrl);
    process.env.CHANNEX_API_URL = 'https://env.example.com';
    expect((await settings.resolveChannexConfig()).baseUrl).toBe('https://env.example.com');
  });

  it('is a no-op (does not throw) when the key was never set', async () => {
    await expect(settings.clearSetting('some_key_never_written')).resolves.toBeUndefined();
  });

  it('clearSettings clears several keys at once', async () => {
    await settings.setEmailConfig({ provider: 'smtp', smtpHost: 'h', smtpUser: 'u', smtpPassword: 'p' }, 'admin');
    await settings.clearSettings([settings.SETTING_KEYS.emailSmtpHost, settings.SETTING_KEYS.emailSmtpUser]);
    const cfg = await settings.resolveEmailConfig();
    expect(cfg.smtp.host).toBeNull();
    expect(cfg.smtp.user).toBeNull();
    expect(cfg.smtp.password).toBe('p'); // untouched
  });

  it('setEmailConfig({ reset }) deletes the named field via the setter itself', async () => {
    await settings.setEmailConfig(
      { provider: 'resend', resendApiKey: 'db-key', from: 'a@b.com' },
      'admin',
    );
    await settings.setEmailConfig({ reset: ['resendApiKey'] }, 'admin');
    process.env.RESEND_API_KEY = 'env-key';
    const cfg = await settings.resolveEmailConfig();
    expect(cfg.resend.apiKey).toBe('env-key'); // fell back to env
    expect(cfg.from).toBe('a@b.com'); // untouched field survives
  });
});

// ---------------------------------------------------------------------------
// describeSettings — the diagnostics view
// ---------------------------------------------------------------------------

describe('describeSettings', () => {
  it('reports source=unset for a key with neither a DB row nor an env fallback', async () => {
    const diag = (await settings.describeSettings()).find((d) => d.key === settings.SETTING_KEYS.channexApiKey);
    expect(diag?.source).toBe('unset');
    expect(diag?.set).toBe(false);
    expect(diag?.envAlsoSet).toBe(false);
  });

  it('reports source=env when only an env fallback is set', async () => {
    process.env.CHANNEX_API_KEY = 'env-only-key';
    const diag = (await settings.describeSettings()).find((d) => d.key === settings.SETTING_KEYS.channexApiKey);
    expect(diag?.source).toBe('env');
    expect(diag?.set).toBe(true);
  });

  it('reports source=db and envAlsoSet=true when both a DB row and env are set', async () => {
    process.env.CHANNEX_API_KEY = 'env-key';
    await settings.setChannexConfig({ apiKey: 'db-key' }, 'admin');
    const diag = (await settings.describeSettings()).find((d) => d.key === settings.SETTING_KEYS.channexApiKey);
    expect(diag?.source).toBe('db');
    expect(diag?.envAlsoSet).toBe(true);
  });

  it('masks secret values but shows plain values in full', async () => {
    await settings.setEmailConfig(
      { smtpUser: 'visible-user@example.com', smtpPassword: 'super-secret-password' },
      'admin',
    );
    const diags = await settings.describeSettings();
    const user = diags.find((d) => d.key === settings.SETTING_KEYS.emailSmtpUser);
    const pw = diags.find((d) => d.key === settings.SETTING_KEYS.emailSmtpPassword);

    expect(user?.masked).toBe('visible-user@example.com');
    expect(pw?.secret).toBe(true);
    expect(pw?.masked).not.toBe('super-secret-password');
    expect(pw?.masked).toMatch(/•/);
    expect(pw?.masked?.endsWith('word')).toBe(true); // last 4 chars preserved
  });

  it('records updatedBy from the most recent write', async () => {
    await settings.setChannexConfig({ apiKey: 'k' }, 'jane@viora.sa');
    const diag = (await settings.describeSettings()).find((d) => d.key === settings.SETTING_KEYS.channexApiKey);
    expect(diag?.updatedBy).toBe('jane@viora.sa');
  });
});
