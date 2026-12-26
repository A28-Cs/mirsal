// VIORA — voidInitiatedPayments / voidPaymentsWithProvider.
//
// A cancelled booking must not leave a still-payable link behind. These
// cover the pure DB-side void (only `initiated` rows flip to `canceled`,
// `paid` rows are never touched — that's a refund decision, out of scope)
// and the best-effort, feature-detected provider-side void.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getPaymentProvider } = vi.hoisted(() => ({
  getPaymentProvider: vi.fn(),
}));

vi.mock('@/lib/payments/provider', () => ({
  // voidPaymentsWithProvider resolves with { requireEnabled: false } so a
  // cancelled booking's link can still be voided at the gateway after an
  // admin switches payments off. The underlying spy stays synchronous so the
  // existing assertions (mockReturnValue / not.toHaveBeenCalled) still read
  // naturally.
  resolvePaymentProvider: async (...args: unknown[]) => getPaymentProvider(...args),
}));

import { voidInitiatedPayments, voidPaymentsWithProvider } from '@/lib/payments/void';

type Row = { id: string; status: string; provider: string; providerId: string | null };

function makeDb(rows: Row[]) {
  const updateMany = vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
    for (const row of rows) {
      if (where.id.in.includes(row.id)) row.status = 'canceled';
    }
    return { count: where.id.in.length };
  });
  // Mirrors a real Prisma `select` — only the requested fields come back.
  const findMany = vi.fn(async ({ where }: { where: { bookingId: string; status: string } }) =>
    rows
      .filter((r) => r.status === where.status)
      .map((r) => ({ id: r.id, provider: r.provider, providerId: r.providerId })),
  );
  return { payment: { findMany, updateMany } };
}

describe('voidInitiatedPayments', () => {
  it('cancels only the initiated payments for the booking, leaving paid ones untouched', async () => {
    const rows: Row[] = [
      { id: 'pay-initiated', status: 'initiated', provider: 'tap', providerId: 'chg_1' },
      { id: 'pay-paid', status: 'paid', provider: 'tap', providerId: 'chg_2' },
    ];
    const db = makeDb(rows);

    const voided = await voidInitiatedPayments(db as never, 'b1');

    expect(voided).toEqual([{ id: 'pay-initiated', provider: 'tap', providerId: 'chg_1' }]);
    expect(rows.find((r) => r.id === 'pay-initiated')!.status).toBe('canceled');
    expect(rows.find((r) => r.id === 'pay-paid')!.status).toBe('paid'); // untouched
    expect(db.payment.updateMany).toHaveBeenCalledTimes(1);
  });

  it('is a no-op (no updateMany call) when there is nothing to void', async () => {
    const db = makeDb([{ id: 'pay-paid', status: 'paid', provider: 'tap', providerId: 'chg_2' }]);
    const voided = await voidInitiatedPayments(db as never, 'b1');
    expect(voided).toEqual([]);
    expect(db.payment.updateMany).not.toHaveBeenCalled();
  });
});

describe('voidPaymentsWithProvider', () => {
  beforeEach(() => {
    getPaymentProvider.mockReset();
  });

  it('calls the provider voidPayment for each payment that has a providerId', async () => {
    const voidPayment = vi.fn(async () => ({ ok: true }));
    getPaymentProvider.mockReturnValue({ name: 'mock', live: false, voidPayment });

    await voidPaymentsWithProvider([
      { id: 'p1', provider: 'tap', providerId: 'chg_1' },
      { id: 'p2', provider: 'tap', providerId: null },
    ]);

    expect(voidPayment).toHaveBeenCalledTimes(1);
    expect(voidPayment).toHaveBeenCalledWith('chg_1');
  });

  it('never throws when the provider has no voidPayment support (feature detection)', async () => {
    getPaymentProvider.mockReturnValue({ name: 'other', live: true });

    await expect(
      voidPaymentsWithProvider([{ id: 'p1', provider: 'other', providerId: 'inv_1' }]),
    ).resolves.toBeUndefined();
  });

  it('never throws when the provider call itself rejects', async () => {
    getPaymentProvider.mockReturnValue({
      name: 'tap',
      live: true,
      voidPayment: vi.fn(async () => {
        throw new Error('network down');
      }),
    });

    await expect(
      voidPaymentsWithProvider([{ id: 'p1', provider: 'tap', providerId: 'chg_1' }]),
    ).resolves.toBeUndefined();
  });

  it('does nothing (does not even call getPaymentProvider) for an empty list', async () => {
    await voidPaymentsWithProvider([]);
    expect(getPaymentProvider).not.toHaveBeenCalled();
  });
});
