import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ---- prisma mock (settings store + message table) -------------------------
const store = new Map<string, string>();
const messages: any[] = [];
let failFindUnique = false;

vi.mock('@/lib/prisma', () => ({
  prisma: {
    appSetting: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (failFindUnique) throw new Error('db down');
        const v = store.get(where.key);
        return v === undefined ? null : { key: where.key, value: v };
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        store.set(where.key, (update?.value ?? create?.value) as string);
        return { key: where.key, value: store.get(where.key) };
      }),
    },
    message: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `msg-${messages.length + 1}`, ...data };
        messages.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = messages.find((m) => m.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
  },
}));

import * as settings from '@/lib/settings/app-settings';
import { dispatchMessage } from '@/lib/messages/send';
import {
  getLockProvider,
  activeProviderName,
  isMockLocks,
  __resetLockProviderCache,
} from '@/lib/locks/provider';
import { messageProviderStatus, __resetMessageProviderCache } from '@/lib/messages/provider';
import { TtlockAuth, type TtlockConfig } from '@/lib/locks/providers/ttlock-auth';

const envSnap = { ...process.env };
beforeEach(() => {
  store.clear();
  messages.length = 0;
  failFindUnique = false;
  settings.__resetSettingsCache();
  __resetLockProviderCache();
  __resetMessageProviderCache();
  Object.assign(process.env, envSnap);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(process.env, envSnap);
});

describe('getSetting DB-error fallback', () => {
  it('returns null (env default takes over) when the DB throws', async () => {
    failFindUnique = true;
    // resolveTtlockConfig relies on getSetting; a DB error must not crash it.
    const cfg = await settings.resolveTtlockConfig();
    expect(cfg.complete).toBe(false);
    expect(cfg.enabled).toBe(false);
  });
});

describe('env-based lock provider registry', () => {
  it('LOCK_PROVIDER=ttlock without creds falls back to mock (safe)', () => {
    process.env.LOCK_PROVIDER = 'ttlock';
    delete process.env.TTLOCK_CLIENT_ID;
    delete process.env.TTLOCK_CLIENT_SECRET;
    delete process.env.TTLOCK_USERNAME;
    delete process.env.TTLOCK_PASSWORD;
    __resetLockProviderCache();
    const p = getLockProvider();
    expect(p.live).toBe(false);
    expect(activeProviderName()).toBe(p.name);
    expect(isMockLocks()).toBe(true);
  });

  it('LOCK_PROVIDER=ttlock with full env creds builds a live TTLock provider', () => {
    process.env.LOCK_PROVIDER = 'ttlock';
    process.env.TTLOCK_CLIENT_ID = 'c';
    process.env.TTLOCK_CLIENT_SECRET = 's';
    process.env.TTLOCK_USERNAME = 'u';
    process.env.TTLOCK_PASSWORD = 'p';
    __resetLockProviderCache();
    const p = getLockProvider();
    expect(p.name).toBe('ttlock');
    expect(p.live).toBe(true);
    expect(isMockLocks()).toBe(false);
  });

  it('default (no env) is the mock provider', () => {
    delete process.env.LOCK_PROVIDER;
    __resetLockProviderCache();
    expect(getLockProvider().live).toBe(false);
  });
});

describe('messageProviderStatus', () => {
  it('reports a status snapshot for email/sms/whatsapp', async () => {
    __resetMessageProviderCache();
    const s = await messageProviderStatus();
    expect(s).toHaveProperty('email');
    expect(s).toHaveProperty('sms');
    expect(s).toHaveProperty('whatsapp');
    expect(typeof s.live).toBe('boolean');
  });
});

describe('dispatchMessage (Phase 2b — whatsapp routing + persistence)', () => {
  it('persists a message row and routes whatsapp through the resolved provider', async () => {
    // No whatsapp config -> mock provider (ok:true), row recorded as sent.
    const res = await dispatchMessage({ channel: 'whatsapp', to: '+966500000000', body: 'اختبار' });
    expect(res.ok).toBe(true);
    expect(res.id).toBeTruthy();
    const row = messages.find((m) => m.id === res.id);
    expect(row.channel).toBe('whatsapp');
    expect(row.status).toBe('sent');
    expect(row.provider).toBe('mock');
  });

  it('routes a live meta_cloud provider when configured, and records failure', async () => {
    await settings.setWhatsAppConfig(
      { enabled: true, provider: 'meta_cloud', metaPhoneNumberId: '1', metaAccessToken: 't' },
      'admin',
    );
    // Stub fetch so the live Meta provider returns an error.
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false, status: 401, json: async () => ({ error: { message: 'bad token' } }),
    })) as unknown as typeof fetch);

    const res = await dispatchMessage({ channel: 'whatsapp', to: '+1', body: 'x' });
    expect(res.ok).toBe(false);
    const row = messages.find((m) => m.id === res.id);
    expect(row.provider).toBe('meta_cloud');
    expect(row.status).toBe('failed');
    expect(row.error).toContain('meta:bad token');
  });
});

describe('TtlockAuth (OAuth token lifecycle)', () => {
  const cfg: TtlockConfig = {
    clientId: 'c', clientSecret: 's', username: 'u', passwordMd5: 'a'.repeat(32),
    apiBase: 'https://euapi.ttlock.com',
  };

  it('fetches and caches an access token (password grant)', async () => {
    const spy = vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ access_token: 'AT1', refresh_token: 'RT1', expires_in: 7776000 }),
    }));
    vi.stubGlobal('fetch', spy as unknown as typeof fetch);
    const auth = new TtlockAuth(cfg);
    expect(await auth.getAccessToken()).toBe('AT1');
    // Second call must be served from cache (no extra fetch).
    expect(await auth.getAccessToken()).toBe('AT1');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('throws a descriptive error when the token endpoint fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false, status: 400, json: async () => ({ errcode: 10003, errmsg: 'invalid client' }),
    })) as unknown as typeof fetch);
    const auth = new TtlockAuth(cfg);
    await expect(auth.getAccessToken()).rejects.toThrow(/ttlock_auth_failed/);
  });

  it('uses the refresh_token grant once the access token is stale', async () => {
    // First response: a token that is already "stale" (expires_in tiny, so the
    // 1h skew makes it due for refresh on the next call). Second response: the
    // refreshed token.
    const bodies: string[] = [];
    const spy = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      const n = bodies.length;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: n === 1 ? 'AT_old' : 'AT_new',
          refresh_token: 'RT_1',
          expires_in: 1, // tiny -> stale under the 1h skew, forces a refresh next time
        }),
      };
    });
    vi.stubGlobal('fetch', spy as unknown as typeof fetch);

    const auth = new TtlockAuth(cfg);
    expect(await auth.getAccessToken()).toBe('AT_old'); // password grant
    expect(await auth.getAccessToken()).toBe('AT_new'); // refresh grant
    expect(bodies[0]).toContain('password=');
    expect(bodies[1]).toContain('grant_type=refresh_token');
    expect(bodies[1]).toContain('refresh_token=RT_1');
  });

  it('falls back to password grant when a refresh fails', async () => {
    let call = 0;
    const spy = vi.fn(async (_url: string, init?: RequestInit) => {
      call++;
      const body = String(init?.body ?? '');
      // 1st call: password grant OK (stale). 2nd: refresh FAILS. 3rd: password grant OK.
      if (body.includes('grant_type=refresh_token')) {
        return { ok: false, status: 400, json: async () => ({ errcode: 10003, errmsg: 'bad refresh' }) };
      }
      return {
        ok: true, status: 200,
        json: async () => ({ access_token: `AT_${call}`, refresh_token: 'RT', expires_in: 1 }),
      };
    });
    vi.stubGlobal('fetch', spy as unknown as typeof fetch);

    const auth = new TtlockAuth(cfg);
    await auth.getAccessToken(); // password grant (stale)
    const token = await auth.getAccessToken(); // refresh fails -> password grant fallback
    expect(token).toMatch(/^AT_/);
  });
});
