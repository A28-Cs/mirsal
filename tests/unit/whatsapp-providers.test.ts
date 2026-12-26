import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  MetaCloudWhatsAppProvider,
  TwilioWhatsAppProvider,
  Dialog360WhatsAppProvider,
  MockWhatsAppProvider,
} from '@/lib/messages/providers/whatsapp';

// Helper to stub global fetch with a controllable JSON response.
function stubFetch(status: number, json: unknown) {
  const spy = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
  })) as unknown as typeof fetch;
  vi.stubGlobal('fetch', spy);
  return spy as unknown as ReturnType<typeof vi.fn>;
}

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MockWhatsAppProvider', () => {
  it('always succeeds and is not live', async () => {
    const p = new MockWhatsAppProvider();
    expect(p.live).toBe(false);
    const r = await p.send({ to: '+966500000000', body: 'hi' });
    expect(r.ok).toBe(true);
    expect(r.providerId).toBeTruthy();
  });
});

describe('MetaCloudWhatsAppProvider (Phase 2b)', () => {
  it('POSTs to the Graph API and returns the message id on success', async () => {
    const spy = stubFetch(200, { messages: [{ id: 'wamid.ABC' }] });
    const p = new MetaCloudWhatsAppProvider({ phoneNumberId: '123', accessToken: 'tok' });
    const r = await p.send({ to: '+966 50 000 0000', body: 'مرحبا' });

    expect(r.ok).toBe(true);
    expect(r.providerId).toBe('wamid.ABC');

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain('graph.facebook.com');
    expect(String(url)).toContain('/123/messages');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.to).toBe('966500000000'); // normalized (digits only)
    expect(body.text.body).toBe('مرحبا');
  });

  it('returns an error when Meta responds with an error payload', async () => {
    stubFetch(400, { error: { message: 'Invalid token' } });
    const p = new MetaCloudWhatsAppProvider({ phoneNumberId: '1', accessToken: 'bad' });
    const r = await p.send({ to: '1', body: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('meta:Invalid token');
  });

  it('captures thrown network errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }) as unknown as typeof fetch);
    const p = new MetaCloudWhatsAppProvider({ phoneNumberId: '1', accessToken: 't' });
    const r = await p.send({ to: '1', body: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('network down');
  });
});

describe('TwilioWhatsAppProvider (Phase 2b)', () => {
  it('sends a form-encoded request with Basic auth and whatsapp: prefixes', async () => {
    const spy = stubFetch(201, { sid: 'SM123' });
    const p = new TwilioWhatsAppProvider({ accountSid: 'AC1', authToken: 'secret', fromNumber: '+14155238886' });
    const r = await p.send({ to: '+966500000000', body: 'hello' });

    expect(r.ok).toBe(true);
    expect(r.providerId).toBe('SM123');

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain('/Accounts/AC1/Messages.json');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
    const body = String((init as RequestInit).body);
    expect(body).toContain('From=whatsapp');
    expect(body).toContain('To=whatsapp');
  });

  it('keeps an existing whatsapp: prefix on the from number', async () => {
    const spy = stubFetch(201, { sid: 'SM9' });
    const p = new TwilioWhatsAppProvider({ accountSid: 'AC', authToken: 't', fromNumber: 'whatsapp:+14155238886' });
    await p.send({ to: '+1', body: 'x' });
    const body = String((spy.mock.calls[0][1] as RequestInit).body);
    expect(body).toContain(encodeURIComponent('whatsapp:+14155238886'));
  });

  it('fails when no sid is returned', async () => {
    stubFetch(400, { message: 'Auth error', code: 20003 });
    const p = new TwilioWhatsAppProvider({ accountSid: 'AC', authToken: 'bad', fromNumber: '+1' });
    const r = await p.send({ to: '+1', body: 'x' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('twilio:Auth error');
  });
});

describe('Dialog360WhatsAppProvider (Phase 2b)', () => {
  it('uses the D360-API-KEY header and default base url', async () => {
    const spy = stubFetch(200, { messages: [{ id: 'gBEG' }] });
    const p = new Dialog360WhatsAppProvider({ apiKey: 'd360key' });
    const r = await p.send({ to: '+966500000000', body: 'hey' });

    expect(r.ok).toBe(true);
    expect(r.providerId).toBe('gBEG');

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toBe('https://waba-v2.360dialog.io/messages');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers['D360-API-KEY']).toBe('d360key');
  });

  it('honours a custom base url and trims trailing slash', async () => {
    const spy = stubFetch(200, { messages: [{ id: 'x' }] });
    const p = new Dialog360WhatsAppProvider({ apiKey: 'k', baseUrl: 'https://custom.io/' });
    await p.send({ to: '+1', body: 'x' });
    expect(String(spy.mock.calls[0][0])).toBe('https://custom.io/messages');
  });

  it('surfaces a 360dialog error body', async () => {
    stubFetch(422, { errors: [{ detail: 'bad number' }] });
    const p = new Dialog360WhatsAppProvider({ apiKey: 'k' });
    // A real (if vendor-rejected) number — a digit-free `to` is covered by
    // the empty-destination guard test below and never reaches the vendor.
    const r = await p.send({ to: '+966500000000', body: 'y' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('dialog360:bad number');
  });
});

describe('empty-destination guard (Meta / Twilio / 360dialog / WaslaTech)', () => {
  // Regression: these four used to hand the vendor a well-formed-looking but
  // undeliverable id ('' / '@c.us' / 'whatsapp:+') for a blank stored number,
  // burning a live API call to learn what the SMS provider already tells us
  // for free. None of these should ever call fetch.
  it('rejects before any network call when the destination has no digits', async () => {
    const spy = stubFetch(200, {});

    const meta = new MetaCloudWhatsAppProvider({ phoneNumberId: '1', accessToken: 't' });
    expect(await meta.send({ to: '', body: 'x' })).toEqual({ ok: false, error: 'invalid_destination' });

    const twilio = new TwilioWhatsAppProvider({ accountSid: 'AC', authToken: 't', fromNumber: '+1' });
    expect(await twilio.send({ to: 'no digits here', body: 'x' })).toEqual({
      ok: false,
      error: 'invalid_destination',
    });

    const dialog360 = new Dialog360WhatsAppProvider({ apiKey: 'k' });
    expect(await dialog360.send({ to: '', body: 'x' })).toEqual({ ok: false, error: 'invalid_destination' });

    expect(spy).not.toHaveBeenCalled();
  });
});
