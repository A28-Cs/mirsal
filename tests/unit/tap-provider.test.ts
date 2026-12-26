import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHmac } from 'crypto';

// The payment provider now resolves DB settings (app_settings) before falling
// back to env, so the settings store has to be backed by something. An empty
// in-memory map means "no DB override" — which is exactly the state these
// env-selection tests are asserting about.
const store = new Map<string, string>();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    appSetting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
        const v = store.get(where.key);
        return v === undefined ? null : { key: where.key, value: v };
      }),
      upsert: vi.fn(async () => ({})),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  },
}));

import {
  TapProvider,
  readTapConfig,
  toTapAmount,
  fromTapAmount,
  currencyDecimals,
  splitPhone,
  mapChargeStatus,
  mapInvoiceStatus,
  type TapConfig,
} from '@/lib/payments/providers/tap';
import {
  resolvePaymentProvider,
  paymentProviderStatus,
  isMockPayments,
} from '@/lib/payments/provider';
import { __resetSettingsCache } from '@/lib/settings/app-settings';

const CFG: TapConfig = {
  secretKey: 'sk_test_secret',
  baseUrl: 'https://api.tap.company/v2',
  mode: 'charge',
  verifyWebhook: true,
};

/** Build the hashstring Tap would send for a charge payload. */
function signCharge(
  payload: {
    id: string;
    amount: number;
    currency: string;
    status: string;
    reference?: { gateway?: string; payment?: string };
    transaction?: { created?: string };
  },
  key = CFG.secretKey,
): string {
  const amount = payload.amount.toFixed(currencyDecimals(payload.currency));
  const toHash =
    `x_id${payload.id}x_amount${amount}x_currency${payload.currency}` +
    `x_gateway_reference${payload.reference?.gateway ?? ''}` +
    `x_payment_reference${payload.reference?.payment ?? ''}` +
    `x_status${payload.status}` +
    `x_created${payload.transaction?.created ?? ''}`;
  return createHmac('sha256', key).update(toHash).digest('hex');
}

function webhookInput(body: unknown, headers: Record<string, string> = {}) {
  return {
    body,
    headers: new Headers(headers),
    url: new URL('https://app.viora.sa/api/payments/webhook'),
  };
}

describe('tap amounts', () => {
  it('converts halalas to Tap decimal majors for 2-decimal currencies', () => {
    expect(toTapAmount(15000, 'SAR')).toBe(150);
    expect(toTapAmount(100, 'SAR')).toBe(1);
    expect(toTapAmount(12345, 'AED')).toBe(123.45);
  });

  it('respects 3-decimal currencies (KWD/BHD/OMR)', () => {
    expect(toTapAmount(15000, 'KWD')).toBe(15);
    expect(toTapAmount(1500, 'BHD')).toBe(1.5);
    expect(currencyDecimals('OMR')).toBe(3);
  });

  it('round-trips back to minor units without drift', () => {
    for (const minor of [100, 999, 12345, 999999]) {
      expect(fromTapAmount(toTapAmount(minor, 'SAR'), 'SAR')).toBe(minor);
    }
  });
});

describe('tap status mapping', () => {
  it('maps a captured charge to paid', () => {
    expect(mapChargeStatus('CAPTURED')).toBe('paid');
  });

  it('treats every rejection variant as failed', () => {
    for (const s of ['FAILED', 'DECLINED', 'RESTRICTED', 'TIMEDOUT']) {
      expect(mapChargeStatus(s)).toBe('failed');
    }
  });

  it('keeps in-flight and unknown statuses open', () => {
    for (const s of ['INITIATED', 'IN_PROGRESS', 'UNKNOWN', undefined, '']) {
      expect(mapChargeStatus(s)).toBe('initiated');
    }
  });

  it('maps invoice statuses on their own scale', () => {
    expect(mapInvoiceStatus('PAID')).toBe('paid');
    expect(mapInvoiceStatus('EXPIRED')).toBe('expired');
    // OVERDUE is still payable — must NOT read as failed.
    expect(mapInvoiceStatus('OVERDUE')).toBe('initiated');
  });
});

describe('splitPhone', () => {
  it('defaults a bare Saudi mobile to country code 966', () => {
    expect(splitPhone('0555123456')).toEqual({ country_code: '966', number: '555123456' });
  });

  it('honours an explicit country code', () => {
    expect(splitPhone('+971501234567')).toEqual({ country_code: '971', number: '501234567' });
    expect(splitPhone('00966555123456')).toEqual({ country_code: '966', number: '555123456' });
  });

  it('returns undefined for empty/garbage input', () => {
    expect(splitPhone('')).toBeUndefined();
    expect(splitPhone(undefined)).toBeUndefined();
  });
});

describe('readTapConfig', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('returns null without a secret key so the registry can fall back', () => {
    delete process.env.TAP_SECRET_KEY;
    expect(readTapConfig()).toBeNull();
  });

  it('defaults to charge mode with verification on', () => {
    process.env.TAP_SECRET_KEY = 'sk_test_x';
    const cfg = readTapConfig();
    expect(cfg?.mode).toBe('charge');
    expect(cfg?.verifyWebhook).toBe(true);
  });

  it('switches to invoice mode and allows disabling verification', () => {
    process.env.TAP_SECRET_KEY = 'sk_test_x';
    process.env.TAP_MODE = 'invoice';
    process.env.TAP_WEBHOOK_VERIFY = 'off';
    const cfg = readTapConfig();
    expect(cfg?.mode).toBe('invoice');
    expect(cfg?.verifyWebhook).toBe(false);
  });
});

describe('TapProvider.createPayment (charge mode)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('sends major-unit amounts and returns the hosted url', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'chg_1',
        status: 'INITIATED',
        transaction: { url: 'https://checkout.tap.company/chg_1' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await new TapProvider(CFG).createPayment({
      amount: 25000, // halalas
      currency: 'SAR',
      description: 'دفعة حجز',
      callbackUrl: 'https://app.viora.sa/api/payments/webhook',
      successUrl: 'https://app.viora.sa/pay/success',
      customer: { name: 'أحمد علي', email: 'a@b.com', phone: '0555123456' },
    });

    expect(res.ok).toBe(true);
    expect(res.providerId).toBe('chg_1');
    expect(res.url).toBe('https://checkout.tap.company/chg_1');
    expect(res.status).toBe('initiated');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.tap.company/v2/charges');
    const sent = JSON.parse((init as { body: string }).body);
    expect(sent.amount).toBe(250); // NOT 25000
    expect(sent.source).toEqual({ id: 'src_all' });
    expect(sent.customer.first_name).toBe('أحمد');
    expect(sent.customer.phone).toEqual({ country_code: '966', number: '555123456' });
    expect(sent.post.url).toBe('https://app.viora.sa/api/payments/webhook');
    expect((init as { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer sk_test_secret',
    );
  });

  // Regression: sending `order: { id: <booking id> }` made Tap reject every
  // charge with `400 1204 Order id is invalid`, which silently broke both the
  // manual payment-link button and the send_payment_link automation action.
  // Tap's `order.id` addresses an Order in THEIR system; our reference belongs
  // in `reference.order` / `metadata`.
  // Regression: invoices are the OPPOSITE of charges — their `order` is a
  // required cart (amount/currency/items), and `due` is mandatory. Omitting
  // them is what the dashboard saw as `tap_400: 3108: Order is empty` when a
  // deployment ran in invoice mode. `payment_methods: ['src_all']` is a charge
  // source id, not an invoice method code (`3115: Invalid payment method`),
  // so the field is omitted entirely. All confirmed against the live API.
  it('invoice mode sends the required order cart, a due date, and no payment_methods', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'inv_1', status: 'CREATED', url: 'https://tap.example/inv_1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await new TapProvider({ ...CFG, mode: 'invoice' }).createPayment({
      amount: 4500, // halalas
      currency: 'SAR',
      description: 'دفعة حجز',
      reference: 'booking_abc123',
    });

    expect(res.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.tap.company/v2/invoices');
    const sent = JSON.parse((init as { body: string }).body);
    expect(sent.order).toEqual({
      amount: 45,
      currency: 'SAR',
      items: [{ amount: 45, currency: 'SAR', name: 'دفعة حجز', quantity: 1 }],
    });
    expect(typeof sent.due).toBe('number'); // defaults ~30d out when no expiresAt
    expect(sent.due).toBeGreaterThan(Date.now());
    expect(sent.expiry).toBe(sent.due);
    expect(sent.payment_methods).toBeUndefined();
    expect(sent.reference).toEqual({ order: 'booking_abc123' });
  });

  it('invoice mode honours an explicit expiresAt as the due date', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'inv_2', status: 'CREATED', url: 'https://tap.example/inv_2' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const expiresAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
    await new TapProvider({ ...CFG, mode: 'invoice' }).createPayment({
      amount: 4500,
      currency: 'SAR',
      description: 'دفعة حجز',
      expiresAt,
    });

    const sent = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(sent.due).toBe(Date.parse(expiresAt));
    expect(sent.expiry).toBe(Date.parse(expiresAt));
  });

  it('never sends an `order` object, but keeps our booking reference', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'chg_2',
        status: 'INITIATED',
        transaction: { url: 'https://checkout.tap.company/chg_2' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await new TapProvider(CFG).createPayment({
      amount: 10000,
      currency: 'SAR',
      description: 'دفعة حجز',
      reference: 'booking_abc123',
    });

    const sent = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(sent.order).toBeUndefined();
    expect(sent.reference).toEqual({ order: 'booking_abc123' });
    expect(sent.metadata).toEqual({ viora_ref: 'booking_abc123' });
  });

  it('surfaces a Tap error envelope instead of throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ errors: [{ code: '2107', description: 'invalid amount' }] }),
      }),
    );
    const res = await new TapProvider(CFG).createPayment({
      amount: 100,
      currency: 'SAR',
      description: 'x',
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('2107');
  });

  it('never throws when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')));
    const res = await new TapProvider(CFG).createPayment({
      amount: 100,
      currency: 'SAR',
      description: 'x',
    });
    expect(res).toEqual({ ok: false, error: 'ECONNRESET' });
  });
});

describe('TapProvider.readStatus', () => {
  it('reads a captured charge as paid with its card brand', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          id: 'chg_1',
          status: 'CAPTURED',
          card: { brand: 'MADA' },
          transaction: { created: '1700000000000' },
        }),
      }),
    );
    const res = await new TapProvider(CFG).readStatus('chg_1');
    expect(res.ok).toBe(true);
    expect(res.status).toBe('paid');
    expect(res.method).toBe('MADA');
    expect(res.paidAt).toBe(new Date(1700000000000).toISOString());
  });

  it('routes inv_ ids to the invoices endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'inv_1', status: 'PAID', transactions: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await new TapProvider(CFG).readStatus('inv_1');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.tap.company/v2/invoices/inv_1');
    expect(res.status).toBe('paid');
  });
});

describe('TapProvider.parseWebhook', () => {
  const paid = {
    id: 'chg_9',
    amount: 250,
    currency: 'SAR',
    status: 'CAPTURED',
    reference: { gateway: 'g1', payment: 'p1' },
    transaction: { created: '1700000000000' },
    card: { brand: 'VISA' },
  };

  it('accepts a correctly signed payload', () => {
    const event = new TapProvider(CFG).parseWebhook(
      webhookInput(paid, { hashstring: signCharge(paid) }),
    );
    expect(event.ok).toBe(true);
    expect(event.providerId).toBe('chg_9');
    expect(event.status).toBe('paid');
    expect(event.method).toBe('VISA');
  });

  it('rejects a tampered amount', () => {
    const event = new TapProvider(CFG).parseWebhook(
      // Signature was computed for 250, body claims 5.
      webhookInput({ ...paid, amount: 5 }, { hashstring: signCharge(paid) }),
    );
    expect(event.ok).toBe(false);
    expect(event.error).toBe('bad_signature');
  });

  it('rejects a payload signed with the wrong key', () => {
    const event = new TapProvider(CFG).parseWebhook(
      webhookInput(paid, { hashstring: signCharge(paid, 'sk_test_other') }),
    );
    expect(event.ok).toBe(false);
  });

  it('rejects an unsigned payload', () => {
    const event = new TapProvider(CFG).parseWebhook(webhookInput(paid));
    expect(event.ok).toBe(false);
    expect(event.error).toBe('missing_signature');
  });

  it('accepts unsigned payloads when verification is explicitly off', () => {
    const provider = new TapProvider({ ...CFG, verifyWebhook: false });
    const event = provider.parseWebhook(webhookInput(paid));
    expect(event.ok).toBe(true);
    expect(event.status).toBe('paid');
  });

  it('ignores a body with no id rather than erroring', () => {
    const event = new TapProvider(CFG).parseWebhook(webhookInput({ status: 'CAPTURED' }));
    expect(event).toEqual({ ok: true, ignored: true });
  });
});

describe('TapProvider saved-card recurring billing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('saveCard authorizes with save_card + auto-void and returns the hosted url', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'auth_1', status: 'INITIATED', transaction: { url: 'https://checkout.tap.company/auth_1' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await new TapProvider(CFG).saveCard({
      currency: 'SAR',
      description: 'حفظ بطاقة',
      customer: { name: 'أحمد علي', email: 'a@b.com', phone: '0555123456' },
      successUrl: 'https://app.viora.sa/register/trial/callback?sub=s1',
      reference: 's1',
    });

    expect(res.ok).toBe(true);
    expect(res.providerId).toBe('auth_1');
    expect(res.url).toBe('https://checkout.tap.company/auth_1');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.tap.company/v2/authorize');
    const sent = JSON.parse((init as { body: string }).body);
    expect(sent.save_card).toBe(true);
    expect(sent.threeDSecure).toBe(true);
    expect(sent.amount).toBe(1); // 1.00 SAR verification hold
    expect(sent.auto).toEqual({ type: 'VOID', time: 60 });
    expect(sent.redirect.url).toBe('https://app.viora.sa/register/trial/callback?sub=s1');
  });

  it('readAuthorize harvests the saved-card refs from a completed authorize', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'auth_1',
        status: 'AUTHORIZED',
        customer: { id: 'cus_9' },
        card: { id: 'card_9', brand: 'VISA', last_four: '4242' },
        payment_agreement: { id: 'pa_9' },
      }),
    }));

    const res = await new TapProvider(CFG).readAuthorize('auth_1');
    expect(res.ok).toBe(true);
    expect(res.captured).toBe(true);
    expect(res.card).toEqual({
      customerId: 'cus_9',
      cardId: 'card_9',
      paymentAgreementId: 'pa_9',
      brand: 'VISA',
      last4: '4242',
    });
  });

  it('readAuthorize reports not-captured for an incomplete authorize', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'auth_1', status: 'INITIATED' }),
    }));
    const res = await new TapProvider(CFG).readAuthorize('auth_1');
    expect(res.ok).toBe(true);
    expect(res.captured).toBe(false);
  });

  it('chargeToken tokenizes the saved card then charges it merchant-initiated', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'tok_5' }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'chg_9', status: 'CAPTURED', card: { brand: 'VISA' } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await new TapProvider(CFG).chargeToken({
      amount: 6900,
      currency: 'SAR',
      description: 'تجديد اشتراك',
      card: { customerId: 'cus_9', cardId: 'card_9', paymentAgreementId: 'pa_9' },
      reference: 's1',
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe('paid');
    expect(res.providerId).toBe('chg_9');

    const [tokUrl, tokInit] = fetchMock.mock.calls[0];
    expect(tokUrl).toBe('https://api.tap.company/v2/tokens');
    expect(JSON.parse((tokInit as { body: string }).body)).toEqual({
      saved_card: { card_id: 'card_9', customer_id: 'cus_9' },
    });

    const [chgUrl, chgInit] = fetchMock.mock.calls[1];
    expect(chgUrl).toBe('https://api.tap.company/v2/charges');
    const chg = JSON.parse((chgInit as { body: string }).body);
    expect(chg.amount).toBe(69); // 69.00 SAR
    expect(chg.customer_initiated).toBe(false);
    expect(chg.source).toEqual({ id: 'tok_5' });
    expect(chg.customer).toEqual({ id: 'cus_9' });
    expect(chg.payment_agreement).toEqual({ id: 'pa_9' });
  });

  it('chargeToken fails cleanly when tokenization is rejected', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ errors: [{ code: '1105', description: 'invalid card' }] }),
    }));
    const res = await new TapProvider(CFG).chargeToken({
      amount: 6900,
      currency: 'SAR',
      description: 'x',
      card: { customerId: 'cus_9', cardId: 'card_9' },
    });
    expect(res.ok).toBe(false);
    expect(res.status).toBe('failed');
    expect(res.error).toContain('1105');
  });

  it('chargeToken refuses to call the gateway without saved-card refs', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await new TapProvider(CFG).chargeToken({
      amount: 6900,
      currency: 'SAR',
      description: 'x',
      card: {},
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('missing_saved_card_refs');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('MockPaymentProvider saved-card simulation', () => {
  it('saveCard round-trips the tap_id back onto the success url', async () => {
    const { MockPaymentProvider } = await import('@/lib/payments/providers/mock');
    const res = await new MockPaymentProvider().saveCard({
      currency: 'SAR',
      description: 'حفظ بطاقة',
      successUrl: 'https://app.viora.sa/register/trial/callback?sub=s1',
      reference: 's1',
    });
    expect(res.ok).toBe(true);
    expect(res.url).toContain('tap_id=');
    expect(res.url).toContain('sub=s1');
  });

  it('readAuthorize returns a fake captured card; chargeToken succeeds', async () => {
    const { MockPaymentProvider } = await import('@/lib/payments/providers/mock');
    const p = new MockPaymentProvider();
    const read = await p.readAuthorize('mock-auth-abcdef12');
    expect(read.captured).toBe(true);
    expect(read.card?.customerId).toBeTruthy();

    const charge = await p.chargeToken({
      amount: 6900,
      currency: 'SAR',
      description: 'تجديد',
      card: read.card!,
    });
    expect(charge.ok).toBe(true);
    expect(charge.status).toBe('paid');
  });

  it('chargeToken fails for the deliberate decline hook (last4 0000)', async () => {
    const { MockPaymentProvider } = await import('@/lib/payments/providers/mock');
    const res = await new MockPaymentProvider().chargeToken({
      amount: 6900,
      currency: 'SAR',
      description: 'تجديد',
      card: { customerId: 'c', cardId: 'k', last4: '0000' },
    });
    expect(res.ok).toBe(false);
    expect(res.status).toBe('failed');
  });
});

// The safety property the whole rollout depends on: until the merchant's real
// keys land, selecting Tap must degrade to the sandbox instead of failing.
describe('payment provider registry — Tap selection', () => {
  const OLD = { ...process.env };

  beforeEach(() => {
    store.clear();
    __resetSettingsCache();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = { ...OLD };
    store.clear();
    __resetSettingsCache();
    vi.restoreAllMocks();
  });

  it('falls back to mock when PAYMENT_PROVIDER=tap but the key is missing', async () => {
    process.env.PAYMENT_PROVIDER = 'tap';
    delete process.env.TAP_SECRET_KEY;
    expect((await resolvePaymentProvider()).name).toBe('mock');
    expect(await isMockPayments()).toBe(true);
    expect(console.warn).toHaveBeenCalled();
  });

  it('goes live once TAP_SECRET_KEY is set — config change only', async () => {
    process.env.PAYMENT_PROVIDER = 'tap';
    process.env.TAP_SECRET_KEY = 'sk_test_x';
    expect(await paymentProviderStatus()).toEqual({
      provider: 'tap',
      live: true,
      liveKey: false, // sk_test_, not sk_live_
      source: 'env',
    });
    expect(await isMockPayments()).toBe(false);
  });

  it('flags a real sk_live_ key so the dashboard can warn about real charges', async () => {
    process.env.PAYMENT_PROVIDER = 'tap';
    process.env.TAP_SECRET_KEY = 'sk_live_realmoney';
    const status = await paymentProviderStatus();
    expect(status.live).toBe(true);
    expect(status.liveKey).toBe(true);
  });

  it('defaults to mock when no provider is selected', async () => {
    delete process.env.PAYMENT_PROVIDER;
    expect((await resolvePaymentProvider()).name).toBe('mock');
  });
});
