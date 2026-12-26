// VIORA — POST /api/payments/webhook, end to end through the real route
// handler (mocked provider + mocked prisma, real settlePaidPayment logic).
//
// Exercises items 6 (settlePaidPayment idempotency) and 7 (fail-closed
// webhook auth) together the way production actually calls them: a rejected
// signature never reaches the DB at all; a valid one flips the Payment to
// 'paid' and settles (revenue Transaction + notification) exactly once — a
// second identical delivery is a no-op because the route's own
// `event.status !== payment.status` guard short-circuits before settle is
// even called again (the concurrent-race case, where two calls both see the
// PRE-update status, is covered at the settle layer by tests/unit/settle-payment.test.ts).

import { describe, it, expect, vi, beforeEach } from 'vitest';

// A tiny mutable "row" so findFirst / findUnique / update all agree on the
// same payment state across the sequence of calls the route + settle make.
function makeStore() {
  return {
    payment: {
      id: 'pay1',
      status: 'initiated' as string,
      providerId: 'chg_1',
      method: null as string | null,
      paidAt: null as Date | null,
      bookingId: 'b1',
      companyId: null as string | null,
      subscriptionId: null as string | null,
      type: 'full',
      amount: 50000,
      currency: 'SAR',
    },
  };
}
let store = makeStore();

const bookingRow = {
  id: 'b1',
  guestName: 'ضيف',
  ownerId: 'own1',
  propertyId: 'p1',
  unitId: 'u1',
  unit: { property: { companyId: null } },
};

const { transactionCreate, createNotification, runAutomation, parseWebhook } = vi.hoisted(() => ({
  transactionCreate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'tx1', ...data })),
  createNotification: vi.fn(async (..._args: unknown[]) => ({ id: 'n1' })),
  runAutomation: vi.fn(async (..._args: unknown[]) => 0),
  parseWebhook: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: {
      findFirst: vi.fn(async ({ where }: { where: { providerId: string } }) =>
        where.providerId === store.payment.providerId ? { ...store.payment } : null,
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === store.payment.id ? { ...store.payment, booking: bookingRow, company: null } : null,
      ),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(store.payment, data);
        return { ...store.payment };
      }),
    },
    transaction: { create: transactionCreate },
    company: { findUnique: vi.fn(async () => null) },
    appSetting: { findUnique: vi.fn(async () => null) },
    user: { findUnique: vi.fn(async () => ({ name: 'مالك' })) },
    property: { findUnique: vi.fn(async () => null) },
    booking: { findUnique: vi.fn(async () => null) },
  },
}));

vi.mock('@/lib/payments/provider', () => ({
  // The webhook route resolves with { requireEnabled: false } — an inbound
  // webhook describes a charge that already exists at the gateway, so it must
  // still be parsed after an admin switches payments off.
  resolvePaymentProvider: async () => ({ name: 'tap', live: true, parseWebhook }),
}));

vi.mock('@/lib/notifications/create', () => ({
  createNotification: (...args: unknown[]) => createNotification(...args),
  safeNotify: async (fn: () => Promise<unknown>) => {
    try { return await fn(); } catch { return null; }
  },
  paymentPaidNotification: (input: unknown) => ({ type: 'payment_paid', ...Object(input) }),
  paymentFailedNotification: (input: unknown) => ({ type: 'payment_failed', ...Object(input) }),
  paymentAfterCancelNotification: (input: unknown) => ({ type: 'payment_after_cancel', ...Object(input) }),
  // Real implementation: these tests assert the notification is scoped to the
  // booking's tenant, so stubbing it would defeat the point.
  propertyScope: (propertyId: string, companyId: string | null | undefined) =>
    companyId ? { companyId, propertyId } : { companyId: null, propertyId },
}));

vi.mock('@/lib/automation/engine', () => ({
  runAutomation: (...args: unknown[]) => runAutomation(...args),
}));

vi.mock('@/lib/data/mappers', () => ({
  mapBooking: (b: unknown) => b,
}));

import { POST } from '@/app/api/payments/webhook/route';

function webhookReq(body: unknown) {
  return POST(new Request('http://localhost/api/payments/webhook', { method: 'POST', body: JSON.stringify(body) }));
}

beforeEach(() => {
  store = makeStore();
  transactionCreate.mockClear();
  createNotification.mockClear();
  runAutomation.mockClear();
  parseWebhook.mockReset();
});

describe('POST /api/payments/webhook — signature auth (item 7)', () => {
  it('rejects (401) an invalid/unsigned webhook before touching the DB', async () => {
    parseWebhook.mockReturnValue({ ok: false, error: 'unauthorized' });
    const res = await webhookReq({ id: 'chg_1', status: 'CAPTURED' });
    expect(res.status).toBe(401);
    expect(transactionCreate).not.toHaveBeenCalled();
  });
});

describe('POST /api/payments/webhook — settle on first paid transition (item 6)', () => {
  it('flips the payment to paid and records exactly one revenue transaction', async () => {
    parseWebhook.mockReturnValue({ ok: true, providerId: 'chg_1', status: 'paid', method: 'mada' });

    const res = await webhookReq({ id: 'chg_1', status: 'CAPTURED' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.received).toBe(true);
    expect(store.payment.status).toBe('paid');
    expect(transactionCreate).toHaveBeenCalledTimes(1);
    expect(transactionCreate.mock.calls[0][0].data.sourcePaymentId).toBe('pay1');
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(runAutomation).toHaveBeenCalledTimes(1);
  });

  it('a duplicate delivery of the same paid event is a no-op — no second transaction, no double notify', async () => {
    parseWebhook.mockReturnValue({ ok: true, providerId: 'chg_1', status: 'paid', method: 'mada' });

    await webhookReq({ id: 'chg_1', status: 'CAPTURED' }); // first delivery — settles
    await webhookReq({ id: 'chg_1', status: 'CAPTURED' }); // Tap retry — same event

    expect(transactionCreate).toHaveBeenCalledTimes(1);
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(runAutomation).toHaveBeenCalledTimes(1);
  });

  it('records a payment that lands on a locally-CANCELLED link, and raises a distinct alert', async () => {
    // Reachable in production: Tap cannot cancel a hosted `chg_` link (see
    // providers/tap.ts voidPayment), so a cancelled booking's checkout URL
    // stays payable. The money is real and must be recorded — but booking it
    // as ordinary revenue used to hide the decision it forces (refund the
    // guest, or reinstate the booking).
    store.payment.status = 'canceled';
    parseWebhook.mockReturnValue({ ok: true, providerId: 'chg_1', status: 'paid', method: 'mada' });

    const res = await webhookReq({ id: 'chg_1', status: 'CAPTURED' });

    expect(res.status).toBe(200);
    expect(store.payment.status).toBe('paid');
    expect(transactionCreate).toHaveBeenCalledTimes(1); // the cash is still booked
    const types = createNotification.mock.calls.map((c) => (c[0] as { type: string }).type);
    expect(types).toContain('payment_after_cancel');
  });

  it('does not raise the after-cancel alert on an ordinary initiated -> paid transition', async () => {
    parseWebhook.mockReturnValue({ ok: true, providerId: 'chg_1', status: 'paid', method: 'mada' });
    await webhookReq({ id: 'chg_1', status: 'CAPTURED' });
    const types = createNotification.mock.calls.map((c) => (c[0] as { type: string }).type);
    expect(types).not.toContain('payment_after_cancel');
  });

  it('tells the company when a payment FAILS instead of updating the row silently', async () => {
    parseWebhook.mockReturnValue({ ok: true, providerId: 'chg_1', status: 'failed' });

    const res = await webhookReq({ id: 'chg_1', status: 'DECLINED' });

    expect(res.status).toBe(200);
    expect(store.payment.status).toBe('failed');
    expect(transactionCreate).not.toHaveBeenCalled(); // nothing was earned
    const types = createNotification.mock.calls.map((c) => (c[0] as { type: string }).type);
    expect(types).toContain('payment_failed');
  });

  it('an unknown providerId is ignored (200, no payment found) rather than erroring', async () => {
    parseWebhook.mockReturnValue({ ok: true, providerId: 'chg_does_not_exist', status: 'paid' });
    const res = await webhookReq({ id: 'chg_does_not_exist', status: 'CAPTURED' });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.ignored).toBe(true);
    expect(transactionCreate).not.toHaveBeenCalled();
  });
});
