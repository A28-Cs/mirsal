import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  WwebjsWhatsAppProvider,
  readWwebjsConfig,
  WaslaTechWhatsAppProvider,
  readWaslaTechConfig,
  toWaslaTechWid,
  MetaCloudWhatsAppProvider,
  Dialog360WhatsAppProvider,
} from '@/lib/messages/providers/whatsapp';
import {
  getEmailProvider,
  getSmsProvider,
  getWhatsAppProvider,
  getMessageProvider,
  isMockMessaging,
  __resetMessageProviderCache,
} from '@/lib/messages/provider';
import {
  getChannelManagerProvider,
  isMockChannelManager,
  __resetChannelManagerCache,
} from '@/lib/channel-manager/provider';

const envSnap = { ...process.env };
beforeEach(() => {
  Object.assign(process.env, envSnap);
  __resetMessageProviderCache();
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(process.env, envSnap);
});

function stubFetch(status: number, json: unknown) {
  const spy = vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => json }));
  vi.stubGlobal('fetch', spy as unknown as typeof fetch);
  return spy;
}

describe('message provider env registry', () => {
  it('exposes email/sms/whatsapp providers and a channel resolver', () => {
    expect(getEmailProvider()).toBeTruthy();
    expect(getSmsProvider()).toBeTruthy();
    expect(getWhatsAppProvider()).toBeTruthy();
    expect(getMessageProvider('email').channel).toBe('email');
    expect(getMessageProvider('sms').channel).toBe('sms');
    expect(getMessageProvider('whatsapp').channel).toBe('whatsapp');
  });

  it('isMockMessaging is true when no live providers are configured', () => {
    // Explicitly clear every provider selector/credential so this asserts the
    // real default (all unset => mock) instead of depending on ambient .env,
    // which now carries live email credentials for production.
    delete process.env.MESSAGE_EMAIL_PROVIDER;
    delete process.env.MESSAGE_SMS_PROVIDER;
    delete process.env.MESSAGE_WHATSAPP_PROVIDER;
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.OURSMS_API_KEY;
    delete process.env.WHATSAPP_SERVICE_URL;
    __resetMessageProviderCache();
    expect(isMockMessaging()).toBe(true);
  });
});

describe('readWwebjsConfig', () => {
  it('returns null without WHATSAPP_SERVICE_URL', () => {
    delete process.env.WHATSAPP_SERVICE_URL;
    expect(readWwebjsConfig()).toBeNull();
  });
  it('reads base url + optional token and trims trailing slash', () => {
    process.env.WHATSAPP_SERVICE_URL = 'http://localhost:4500/';
    process.env.WHATSAPP_SERVICE_TOKEN = 'tkn';
    const cfg = readWwebjsConfig();
    expect(cfg?.baseUrl).toBe('http://localhost:4500');
    expect(cfg?.token).toBe('tkn');
  });
});

describe('WwebjsWhatsAppProvider', () => {
  it('sends successfully when the gateway returns ok', async () => {
    stubFetch(200, { ok: true, providerId: 'wa-1' });
    const p = new WwebjsWhatsAppProvider({ baseUrl: 'http://gw', token: 't' });
    const r = await p.send({ to: '+1', body: 'hi' });
    expect(r).toEqual({ ok: true, providerId: 'wa-1' });
  });
  it('reports gateway failure with a wwebjs-prefixed error', async () => {
    stubFetch(500, { ok: false, error: 'not ready' });
    const p = new WwebjsWhatsAppProvider({ baseUrl: 'http://gw' });
    const r = await p.send({ to: '+1', body: 'hi' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('wwebjs:not ready');
  });
  it('getGatewayStatus reports reachable/ready', async () => {
    stubFetch(200, { status: 'CONNECTED', ready: true, qr: null });
    const p = new WwebjsWhatsAppProvider({ baseUrl: 'http://gw' });
    const s = await p.getGatewayStatus();
    expect(s.reachable).toBe(true);
    expect(s.ready).toBe(true);
  });
  it('getGatewayStatus returns unreachable on network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('x'); }) as unknown as typeof fetch);
    const p = new WwebjsWhatsAppProvider({ baseUrl: 'http://gw' });
    expect((await p.getGatewayStatus()).reachable).toBe(false);
  });
});

describe('readWaslaTechConfig', () => {
  it('returns null without device id/token', () => {
    delete process.env.WASLATECH_DEVICE_ID;
    delete process.env.WASLATECH_DEVICE_TOKEN;
    expect(readWaslaTechConfig()).toBeNull();
  });
  it('reads device id/token + default api base', () => {
    process.env.WASLATECH_DEVICE_ID = 'dev1';
    process.env.WASLATECH_DEVICE_TOKEN = 'tok1';
    delete process.env.WASLATECH_API_BASE;
    const cfg = readWaslaTechConfig();
    expect(cfg).toEqual({
      apiBase: 'https://api.waslatech.io',
      deviceId: 'dev1',
      deviceToken: 'tok1',
    });
  });
});

describe('toWaslaTechWid', () => {
  it('strips non-digits and appends @c.us', () => {
    expect(toWaslaTechWid('+966 50 000 0000')).toBe('966500000000@c.us');
  });
});

describe('WaslaTechWhatsAppProvider', () => {
  it('sends with Basic auth (deviceId:deviceToken) and the @c.us wid', async () => {
    // The real WaslaTech API returns { qId, jobId } (lowercase q) — see the
    // comment in WaslaTechWhatsAppProvider.send(). 'QId' was a typo here that
    // meant the provider's own extraction (`json?.qId`) never matched.
    const spy = stubFetch(200, { qId: 'q-1' });
    const p = new WaslaTechWhatsAppProvider({
      apiBase: 'https://api.waslatech.io',
      deviceId: 'dev1',
      deviceToken: 'tok1',
    });
    const r = await p.send({ to: '+966500000000', body: 'hi' });
    expect(r).toEqual({ ok: true, providerId: 'q-1' });

    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toBe('https://api.waslatech.io/devices/dev1/messages/text');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Basic ${Buffer.from('dev1:tok1').toString('base64')}`);
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.to).toBe('966500000000@c.us');
  });
  it('reports a device-not-ready 503 with the error message', async () => {
    stubFetch(503, { status: 503, errorCode: '', message: 'Device not ready' });
    const p = new WaslaTechWhatsAppProvider({ apiBase: 'https://api.waslatech.io', deviceId: 'd', deviceToken: 't' });
    const r = await p.send({ to: '+1', body: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('waslatech_503');
    expect(r.error).toContain('Device not ready');
  });
  it('getGatewayStatus reports ready when clientStatus=authorized', async () => {
    stubFetch(200, { deviceStatus: 'started', clientStatus: 'authorized', meta: { plan: 'Basic' } });
    const p = new WaslaTechWhatsAppProvider({ apiBase: 'https://api.waslatech.io', deviceId: 'd', deviceToken: 't' });
    const s = await p.getGatewayStatus();
    expect(s.reachable).toBe(true);
    expect(s.ready).toBe(true);
    expect(s.qr).toBeNull();
  });
  it('getGatewayStatus returns unreachable on network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('x'); }) as unknown as typeof fetch);
    const p = new WaslaTechWhatsAppProvider({ apiBase: 'https://api.waslatech.io', deviceId: 'd', deviceToken: 't' });
    expect((await p.getGatewayStatus()).reachable).toBe(false);
  });

  // Regression: a blank stored number used to produce the well-formed-looking
  // but undeliverable wid '@c.us', burning a live API call rather than
  // failing cheaply — same guard the SMS provider already has.
  it('rejects an empty destination without calling the API', async () => {
    const spy = stubFetch(200, { qId: 'q-1' });
    const p = new WaslaTechWhatsAppProvider({ apiBase: 'https://api.waslatech.io', deviceId: 'd', deviceToken: 't' });
    const r = await p.send({ to: '', body: 'x' });
    expect(r).toEqual({ ok: false, error: 'invalid_destination' });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('message registry — env-selected waslatech provider', () => {
  it('MESSAGE_WHATSAPP_PROVIDER=waslatech + device creds builds a live provider', () => {
    process.env.MESSAGE_WHATSAPP_PROVIDER = 'waslatech';
    process.env.WASLATECH_DEVICE_ID = 'dev1';
    process.env.WASLATECH_DEVICE_TOKEN = 'tok1';
    __resetMessageProviderCache();
    const p = getWhatsAppProvider();
    expect(p.name).toBe('waslatech');
    expect(p.live).toBe(true);
  });

  it('MESSAGE_WHATSAPP_PROVIDER=waslatech without creds falls back to mock', () => {
    process.env.MESSAGE_WHATSAPP_PROVIDER = 'waslatech';
    delete process.env.WASLATECH_DEVICE_ID;
    delete process.env.WASLATECH_DEVICE_TOKEN;
    __resetMessageProviderCache();
    expect(getWhatsAppProvider().live).toBe(false);
  });
});

describe('whatsapp providers — success/edge branches', () => {
  it('MetaCloud returns undefined providerId when messages array is empty', async () => {
    stubFetch(200, {});
    const p = new MetaCloudWhatsAppProvider({ phoneNumberId: '1', accessToken: 't' });
    const r = await p.send({ to: '+1', body: 'x' });
    expect(r.ok).toBe(true);
    expect(r.providerId).toBeUndefined();
  });
  it('Dialog360 http error without body yields dialog360_http_<code>', async () => {
    stubFetch(503, null);
    const p = new Dialog360WhatsAppProvider({ apiKey: 'k' });
    const r = await p.send({ to: '+1', body: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('dialog360_http_503');
  });
});

describe('message registry — env-selected live providers', () => {
  it('MESSAGE_WHATSAPP_PROVIDER=wwebjs + service url builds a live wwebjs provider', () => {
    process.env.MESSAGE_WHATSAPP_PROVIDER = 'wwebjs';
    process.env.WHATSAPP_SERVICE_URL = 'http://gw:4500';
    __resetMessageProviderCache();
    const p = getWhatsAppProvider();
    expect(p.name).toBe('wwebjs');
    expect(p.live).toBe(true);
  });

  it('MESSAGE_WHATSAPP_PROVIDER=wwebjs without url falls back to mock', () => {
    process.env.MESSAGE_WHATSAPP_PROVIDER = 'wwebjs';
    delete process.env.WHATSAPP_SERVICE_URL;
    __resetMessageProviderCache();
    expect(getWhatsAppProvider().live).toBe(false);
  });
});

describe('channel-manager env registry', () => {
  it('provides a provider and a mock-mode flag', () => {
    expect(getChannelManagerProvider()).toBeTruthy();
    expect(typeof isMockChannelManager()).toBe('boolean');
  });

  it('CHANNEL_MANAGER_PROVIDER=channex + env creds builds a live provider', () => {
    process.env.CHANNEL_MANAGER_PROVIDER = 'channex';
    process.env.CHANNEX_API_URL = 'https://api.channex.io/v1';
    process.env.CHANNEX_API_KEY = 'envkey';
    __resetChannelManagerCache();
    const p = getChannelManagerProvider();
    expect(p.live).toBe(true);
    expect(isMockChannelManager()).toBe(false);
    __resetChannelManagerCache();
  });

  it('CHANNEL_MANAGER_PROVIDER=channex without creds falls back to mock', () => {
    process.env.CHANNEL_MANAGER_PROVIDER = 'channex';
    delete process.env.CHANNEX_API_URL;
    delete process.env.CHANNEX_API_KEY;
    __resetChannelManagerCache();
    expect(getChannelManagerProvider().live).toBe(false);
    __resetChannelManagerCache();
  });
});
