import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TtlockProvider } from '@/lib/locks/providers/ttlock';
import { toMd5, readTtlockConfig, type TtlockConfig } from '@/lib/locks/providers/ttlock-auth';
import { listAccountLocks } from '@/lib/locks/providers/ttlock-account';

const CFG: TtlockConfig = {
  clientId: 'cid',
  clientSecret: 'csecret',
  username: 'user',
  passwordMd5: 'a'.repeat(32),
  apiBase: 'https://euapi.ttlock.com',
};

/**
 * Route mocked fetch calls: any /oauth2/token request returns a token; every
 * other URL returns the provided api response. Returns the fetch spy.
 */
function routeFetch(apiResponse: unknown, apiStatus = 200) {
  const spy = vi.fn(async (url: string | URL, _init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/oauth2/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'AT', refresh_token: 'RT', expires_in: 7776000 }),
      };
    }
    return { ok: apiStatus < 300, status: apiStatus, json: async () => apiResponse };
  });
  vi.stubGlobal('fetch', spy as unknown as typeof fetch);
  return spy;
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('toMd5 (ttlock-auth helper)', () => {
  it('hashes plaintext to 32 hex chars', () => {
    expect(toMd5('hello')).toMatch(/^[a-f0-9]{32}$/);
  });
  it('passes through an already-md5 value unchanged', () => {
    const h = 'b'.repeat(32);
    expect(toMd5(h)).toBe(h);
  });
});

describe('readTtlockConfig (env)', () => {
  const snap = { ...process.env };
  afterEach(() => { Object.assign(process.env, snap); });

  it('returns null when creds are missing', () => {
    delete process.env.TTLOCK_CLIENT_ID;
    delete process.env.TTLOCK_CLIENT_SECRET;
    delete process.env.TTLOCK_USERNAME;
    delete process.env.TTLOCK_PASSWORD;
    expect(readTtlockConfig()).toBeNull();
  });

  it('reads a full config and md5-hashes the password', () => {
    process.env.TTLOCK_CLIENT_ID = 'c';
    process.env.TTLOCK_CLIENT_SECRET = 's';
    process.env.TTLOCK_USERNAME = 'u';
    process.env.TTLOCK_PASSWORD = 'plain';
    const cfg = readTtlockConfig();
    expect(cfg).not.toBeNull();
    expect(cfg!.passwordMd5).toMatch(/^[a-f0-9]{32}$/);
    expect(cfg!.apiBase).toBe('https://euapi.ttlock.com');
  });
});

describe('TtlockProvider', () => {
  it('is live and named ttlock', () => {
    const p = new TtlockProvider(CFG);
    expect(p.live).toBe(true);
    expect(p.name).toBe('ttlock');
  });

  it('generateCode clamps to 4..9 digits', () => {
    const p = new TtlockProvider(CFG);
    expect(p.generateCode(2)).toMatch(/^\d{4}$/);
    expect(p.generateCode(4)).toMatch(/^\d{4}$/);
    expect(p.generateCode(20)).toMatch(/^\d{9}$/);
  });

  it('provisionCode posts to /v3/keyboardPwd/add and returns the id', async () => {
    const spy = routeFetch({ keyboardPwdId: 55123 });
    const p = new TtlockProvider(CFG);
    const res = await p.provisionCode({
      lockExternalId: '999',
      code: '1234',
      validFrom: new Date(0),
      validTo: new Date(1000),
      label: 'ضيف',
    });
    expect(res.externalCodeId).toBe('55123');
    const apiCall = spy.mock.calls.find((c) => String(c[0]).includes('/v3/keyboardPwd/add'));
    expect(apiCall).toBeTruthy();
    const body = String((apiCall![1] as RequestInit).body);
    expect(body).toContain('lockId=999');
    expect(body).toContain('keyboardPwd=1234');
    expect(body).toContain('addType=2');
  });

  it('provisionCode throws when TTLock returns an errcode', async () => {
    routeFetch({ errcode: -3003, errmsg: 'gateway offline' });
    const p = new TtlockProvider(CFG);
    await expect(
      p.provisionCode({ lockExternalId: '1', code: '1234', validFrom: new Date(), validTo: new Date(), label: 'x' }),
    ).rejects.toThrow(/ttlock_provisionCode_failed/);
  });

  it('unlock returns ok:true on errcode 0', async () => {
    routeFetch({ errcode: 0 });
    const p = new TtlockProvider(CFG);
    expect(await p.unlock('123')).toEqual({ ok: true });
  });

  it('unlock returns ok:false on a non-zero errcode', async () => {
    routeFetch({ errcode: -2012 });
    const p = new TtlockProvider(CFG);
    expect(await p.unlock('123')).toEqual({ ok: false });
  });

  it('readStatus maps electricQuantity to battery/online', async () => {
    routeFetch({ electricQuantity: 87, errcode: 0 });
    const p = new TtlockProvider(CFG);
    expect(await p.readStatus('123')).toEqual({ battery: 87, online: true });
  });

  it('readStatus treats electricQuantity -1 as offline', async () => {
    routeFetch({ electricQuantity: -1 });
    const p = new TtlockProvider(CFG);
    expect(await p.readStatus('123')).toEqual({ battery: 0, online: false });
  });

  it('throws a clear error when lockId is missing/invalid', async () => {
    routeFetch({});
    const p = new TtlockProvider(CFG);
    await expect(p.unlock(undefined)).rejects.toThrow('ttlock_missing_lockId');
    await expect(p.unlock('not-a-number')).rejects.toThrow('ttlock_missing_lockId');
  });

  it('revokeCode is a no-op without an external code id', async () => {
    const spy = routeFetch({ errcode: 0 });
    const p = new TtlockProvider(CFG);
    await p.revokeCode(undefined);
    // no api call to keyboardPwd/delete
    expect(spy.mock.calls.some((c) => String(c[0]).includes('/v3/keyboardPwd/delete'))).toBe(false);
  });

  it('revokeCode splits a "lockId:pwdId" external id', async () => {
    const spy = routeFetch({ errcode: 0 });
    const p = new TtlockProvider(CFG);
    await p.revokeCode('321:98765');
    const del = spy.mock.calls.find((c) => String(c[0]).includes('/v3/keyboardPwd/delete'));
    const body = String((del![1] as RequestInit).body);
    expect(body).toContain('lockId=321');
    expect(body).toContain('keyboardPwdId=98765');
    expect(body).toContain('deleteType=2');
  });
});

describe('listAccountLocks (ttlock-account)', () => {
  it('maps the TTLock lock-list response into VIORA-friendly rows', async () => {
    routeFetch({
      errcode: 0,
      pages: 1,
      list: [
        { lockId: 7600001, lockName: '115-F4', lockMac: 'AA:BB:CC:DD:EE:FF', electricQuantity: 60, hasGateway: 1 },
        { lockId: 7600002, lockName: 'Sufana A7', lockMac: '11:22:33:44:55:66', electricQuantity: 80, hasGateway: 0 },
      ],
    });
    const locks = await listAccountLocks(CFG);
    expect(locks).toEqual([
      { lockId: 7600001, lockName: '115-F4', lockMac: 'AA:BB:CC:DD:EE:FF', battery: 60, hasGateway: true },
      { lockId: 7600002, lockName: 'Sufana A7', lockMac: '11:22:33:44:55:66', battery: 80, hasGateway: false },
    ]);
  });

  it('falls back to a generated name and null fields when TTLock omits them', async () => {
    routeFetch({ errcode: 0, pages: 1, list: [{ lockId: 42 }] });
    const locks = await listAccountLocks(CFG);
    expect(locks).toEqual([
      { lockId: 42, lockName: 'قفل #42', lockMac: null, battery: null, hasGateway: null },
    ]);
  });

  it('throws a clear error when TTLock returns an errcode', async () => {
    routeFetch({ errcode: 10003, errmsg: 'invalid accessToken' });
    await expect(listAccountLocks(CFG)).rejects.toThrow(/ttlock_listLocks_failed/);
  });

  it('paginates until the reported page count is exhausted', async () => {
    let call = 0;
    const spy = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/oauth2/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'AT', expires_in: 7776000 }) };
      }
      call += 1;
      const page = call === 1
        ? { errcode: 0, pages: 2, list: [{ lockId: 1, lockName: 'A' }] }
        : { errcode: 0, pages: 2, list: [{ lockId: 2, lockName: 'B' }] };
      return { ok: true, status: 200, json: async () => page };
    });
    vi.stubGlobal('fetch', spy as unknown as typeof fetch);

    const locks = await listAccountLocks(CFG);
    expect(locks.map((l) => l.lockId)).toEqual([1, 2]);
    // 1 token call + 2 list-page calls
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
