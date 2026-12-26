// VIORA — refreshPaymentStatus: expiry enforcement + provider-read throttle.
//
// Two gaps this covers:
//   1. `expiresAt` was stored, mapped and displayed but NOTHING ever acted on
//      it — and in Tap's `charge` mode it isn't even sent to the gateway, so
//      an "expiring" link never expired.
//   2. GET /api/payments/[id]/public-status is unauthenticated, so anyone
//      holding a payment id could drive one outbound gateway call per request
//      simply by polling it. That route now passes a throttle.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { paymentUpdate, readStatus, voidPayment, settlePaidPayment, notifyPaymentFailed } =
  vi.hoisted(() => ({
    paymentUpdate: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
      ...basePayment,
      id: where.id,
      ...data,
    })),
    readStatus: vi.fn(async () => ({ ok: true, status: 'initiated' })),
    voidPayment: vi.fn(async () => ({ ok: true })),
    settlePaidPayment: vi.fn(async () => undefined),
    notifyPaymentFailed: vi.fn(async () => undefined),
  }));

const basePayment = {
  id: 'pay1',
  status: 'initiated',
  providerId: 'chg_1',
  method: null,
  paidAt: null,
  expiresAt: null as Date | null,
  amount: 5000,
  currency: 'SAR',
};

vi.mock('@/lib/prisma', () => ({
  prisma: { payment: { update: paymentUpdate } },
}));

vi.mock('@/lib/payments/provider', () => ({
  resolvePaymentProvider: async () => ({ name: 'tap', live: true, readStatus, voidPayment }),
}));

vi.mock('@/lib/payments/settle', () => ({
  settlePaidPayment: (...a: unknown[]) => settlePaidPayment(...(a as [])),
  notifyPaymentFailed: (...a: unknown[]) => notifyPaymentFailed(...(a as [])),
}));

import { refreshPaymentStatus } from '@/lib/payments/status';

type P = Parameters<typeof refreshPaymentStatus>[0];
const payment = (over: Partial<typeof basePayment> = {}) =>
  ({ ...basePayment, ...over }) as unknown as P;

const HOUR = 3_600_000;

beforeEach(() => {
  paymentUpdate.mockClear();
  readStatus.mockClear();
  voidPayment.mockClear();
  settlePaidPayment.mockClear();
  notifyPaymentFailed.mockClear();
  readStatus.mockResolvedValue({ ok: true, status: 'initiated' });
});

describe('refreshPaymentStatus — expiry', () => {
  it('flips a past-expiry initiated payment to expired without asking the provider', async () => {
    const out = await refreshPaymentStatus(
      payment({ id: 'pay-exp', expiresAt: new Date(Date.now() - HOUR) }),
    );
    expect(paymentUpdate).toHaveBeenCalledTimes(1);
    expect(paymentUpdate.mock.calls[0][0].data).toEqual({ status: 'expired' });
    expect(out.status).toBe('expired');
    expect(readStatus).not.toHaveBeenCalled();
  });

  it('best-effort voids the expired link at the gateway', async () => {
    await refreshPaymentStatus(payment({ expiresAt: new Date(Date.now() - HOUR) }));
    expect(voidPayment).toHaveBeenCalledWith('chg_1');
  });

  it('survives a gateway that refuses the void (Tap charge mode)', async () => {
    voidPayment.mockRejectedValueOnce(new Error('tap_charge_cancel_unsupported'));
    const out = await refreshPaymentStatus(payment({ expiresAt: new Date(Date.now() - HOUR) }));
    expect(out.status).toBe('expired');
  });

  it('leaves a not-yet-expired link alone and still polls the provider', async () => {
    await refreshPaymentStatus(payment({ id: 'pay-live', expiresAt: new Date(Date.now() + HOUR) }));
    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(readStatus).toHaveBeenCalledTimes(1);
  });

  it('does not re-expire an already-paid payment that carries a past expiresAt', async () => {
    const out = await refreshPaymentStatus(
      payment({ id: 'pay-paid', status: 'paid', expiresAt: new Date(Date.now() - HOUR) }),
    );
    expect(out.status).toBe('paid');
    expect(paymentUpdate).not.toHaveBeenCalled();
  });
});

describe('refreshPaymentStatus — provider-read throttle', () => {
  it('skips a repeat provider read inside the throttle window', async () => {
    const p = payment({ id: 'pay-throttle' });
    await refreshPaymentStatus(p, { throttleMs: 5000 });
    await refreshPaymentStatus(p, { throttleMs: 5000 });
    await refreshPaymentStatus(p, { throttleMs: 5000 });
    expect(readStatus).toHaveBeenCalledTimes(1);
  });

  it('does not throttle callers that ask for a fresh read (the dashboard)', async () => {
    const p = payment({ id: 'pay-unthrottled' });
    await refreshPaymentStatus(p);
    await refreshPaymentStatus(p);
    expect(readStatus).toHaveBeenCalledTimes(2);
  });
});

describe('refreshPaymentStatus — transitions', () => {
  it('settles once on the first transition to paid', async () => {
    readStatus.mockResolvedValue({ ok: true, status: 'paid' });
    await refreshPaymentStatus(payment({ id: 'pay-settle' }));
    expect(settlePaidPayment).toHaveBeenCalledTimes(1);
  });

  it('raises the failure alert on the first transition to failed', async () => {
    readStatus.mockResolvedValue({ ok: true, status: 'failed' });
    await refreshPaymentStatus(payment({ id: 'pay-failed' }));
    expect(notifyPaymentFailed).toHaveBeenCalledTimes(1);
    expect(settlePaidPayment).not.toHaveBeenCalled();
  });

  it('does nothing when the provider reports the status we already have', async () => {
    await refreshPaymentStatus(payment({ id: 'pay-same' }));
    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(notifyPaymentFailed).not.toHaveBeenCalled();
  });
});
