import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ChannexChannelManagerProvider } from '@/lib/channel-manager/providers/channex';

function stubFetch(status: number, json: unknown) {
  const spy = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
  }));
  vi.stubGlobal('fetch', spy as unknown as typeof fetch);
  return spy;
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

const cfg = { baseUrl: 'https://staging.channex.io/api/v1', apiKey: 'k', propertyId: 'prop-1' };

describe('ChannexChannelManagerProvider.provisionUnit', () => {
  it('creates a room type then a rate plan and returns both ids', async () => {
    const spy = vi.fn(async (url: string, _init?: RequestInit) => {
      if (String(url).endsWith('/room_types')) {
        return { ok: true, status: 201, json: async () => ({ data: { id: 'room-1' } }) };
      }
      return { ok: true, status: 201, json: async () => ({ data: { id: 'rate-1' } }) };
    });
    vi.stubGlobal('fetch', spy as unknown as typeof fetch);

    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.provisionUnit({ title: 'Twin Room', occAdults: 2, currency: 'SAR' });

    expect(r).toEqual({ ok: true, roomTypeId: 'room-1', ratePlanId: 'rate-1' });

    const roomTypeCall = spy.mock.calls.find((c) => String(c[0]).endsWith('/room_types'));
    const body = JSON.parse((roomTypeCall![1] as RequestInit).body as string);
    expect(body.room_type.property_id).toBe('prop-1');
    expect(body.room_type.title).toBe('Twin Room');

    const ratePlanCall = spy.mock.calls.find((c) => String(c[0]).endsWith('/rate_plans'));
    const rateBody = JSON.parse((ratePlanCall![1] as RequestInit).body as string);
    expect(rateBody.rate_plan.room_type_id).toBe('room-1');
    expect(rateBody.rate_plan.property_id).toBe('prop-1');
  });

  it('fails without a configured property id', async () => {
    const p = new ChannexChannelManagerProvider({ baseUrl: cfg.baseUrl, apiKey: cfg.apiKey });
    const r = await p.provisionUnit({ title: 'x', occAdults: 2, currency: 'SAR' });
    expect(r).toEqual({ ok: false, error: 'missing_property_id' });
  });

  it('surfaces failure when room type creation fails', async () => {
    stubFetch(422, { errors: { detail: 'title is required' } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.provisionUnit({ title: '', occAdults: 2, currency: 'SAR' });
    expect(r.ok).toBe(false);
  });
});

describe('ChannexChannelManagerProvider.pushAvailability', () => {
  it('injects property_id into every value and returns the task id', async () => {
    const spy = stubFetch(200, { data: [{ id: 'task-1', type: 'task' }], meta: { message: 'Success' } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.pushAvailability([
      { room_type_id: 'room-1', date_from: '2026-08-01', date_to: '2026-08-05', availability: 1 },
    ]);
    expect(r).toEqual({ ok: true, taskId: 'task-1' });

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toBe('https://staging.channex.io/api/v1/availability');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.values[0].property_id).toBe('prop-1');
    expect(body.values[0].room_type_id).toBe('room-1');
  });

  it('classifies a 429 response as rate_limited', async () => {
    stubFetch(429, { errors: { code: 'http_too_many_requests', title: 'Too Many Requests' } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.pushAvailability([{ room_type_id: 'r', date: '2026-08-01', availability: 0 }]);
    expect(r.ok).toBe(false);
    expect((r as { code?: string }).code).toBe('rate_limited');
  });

  it('classifies a 500 response as server_error', async () => {
    stubFetch(500, null);
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.pushAvailability([{ room_type_id: 'r', date: '2026-08-01', availability: 0 }]);
    expect(r.ok).toBe(false);
    expect((r as { code?: string }).code).toBe('server_error');
  });
});

describe('ChannexChannelManagerProvider.getBookingRevision', () => {
  it('returns the revision attributes on success', async () => {
    const spy = stubFetch(200, { data: { attributes: { id: 'rev-1', status: 'new', booking_id: 'bk-1' } } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.getBookingRevision('rev-1');
    expect(r).toEqual({ ok: true, revision: { id: 'rev-1', status: 'new', booking_id: 'bk-1' } });
    expect(String(spy.mock.calls[0][0])).toBe('https://staging.channex.io/api/v1/booking_revisions/rev-1');
  });

  it('fails when the response has no attributes', async () => {
    stubFetch(200, { data: {} });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.getBookingRevision('rev-1');
    expect(r).toEqual({ ok: false, error: 'no_revision_data' });
  });
});

describe('ChannexChannelManagerProvider.ackBookingRevision', () => {
  it('POSTs to the ack endpoint', async () => {
    const spy = stubFetch(200, { meta: { message: 'Success' } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.ackBookingRevision('rev-1');
    expect(r).toEqual({ ok: true });
    expect(String(spy.mock.calls[0][0])).toBe('https://staging.channex.io/api/v1/booking_revisions/rev-1/ack');
    expect((spy.mock.calls[0][1] as RequestInit).method).toBe('POST');
  });
});

describe('ChannexChannelManagerProvider.registerWebhook', () => {
  it('sends the callback url + custom headers and returns the webhook id', async () => {
    const spy = stubFetch(201, { data: { id: 'wh-1' } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.registerWebhook({
      callbackUrl: 'https://vioraops.vip/api/channel-manager/channex/webhook',
      headers: { 'X-Viora-Channex-Secret': 'shh' },
      propertyId: 'prop-1',
    });
    expect(r).toEqual({ ok: true, id: 'wh-1' });
    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.webhook.callback_url).toBe('https://vioraops.vip/api/channel-manager/channex/webhook');
    expect(body.webhook.headers).toEqual({ 'X-Viora-Channex-Secret': 'shh' });
    expect(body.webhook.is_global).toBe(false);
  });
});

describe('ChannexChannelManagerProvider.pushRestrictions', () => {
  it('sends rate as a decimal string and returns the task id', async () => {
    const spy = stubFetch(200, { data: [{ id: 'task-2', type: 'task' }], meta: { message: 'Success' } });
    const p = new ChannexChannelManagerProvider(cfg);
    const r = await p.pushRestrictions([
      { rate_plan_id: 'rate-1', date_from: '2026-08-01', date_to: '2026-08-05', rate: '250.00' },
    ]);
    expect(r).toEqual({ ok: true, taskId: 'task-2' });

    const body = JSON.parse((spy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.values[0].rate).toBe('250.00');
    expect(body.values[0].rate_plan_id).toBe('rate-1');
  });
});
