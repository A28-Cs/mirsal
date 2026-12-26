// VIORA — POST /api/transactions creates a backing Payment for manual
// booking revenue.
//
// Before this change, a manual cash entry (type: revenue, tied to a
// bookingId) only ever wrote a Transaction row. The Payments module reads
// exclusively from the Payment table (summarizeBookingPayments in
// @/lib/payments/amounts), so that cash was invisible there even though
// /financial (which reads Transaction) showed it as collected. Now the route
// atomically creates a `Payment(status: 'paid', provider: 'manual')` row
// alongside the Transaction, linked by Transaction.sourcePaymentId.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { paymentCreate, transactionCreate, propertyFindUnique, bookingFindUnique, createNotification, runAutomation } = vi.hoisted(() => ({
  paymentCreate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'pay-manual-1',
    ...data,
  })),
  transactionCreate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'tx-manual-1',
    createdAt: new Date(),
    ...data,
  })),
  propertyFindUnique: vi.fn(async () => ({ companyId: 'co1', ownerId: 'own1' })),
  // Null by default: most cases here don't care about the notification path.
  bookingFindUnique: vi.fn(async () => null as unknown),
  createNotification: vi.fn(async (..._args: unknown[]) => ({ id: 'n1' })),
  runAutomation: vi.fn(async (..._args: unknown[]) => 0),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    property: { findUnique: propertyFindUnique },
    company: { findUnique: vi.fn(async () => null) },
    appSetting: { findUnique: vi.fn(async () => null) },
    user: { findUnique: vi.fn(async () => ({ name: 'مالك' })) },
    booking: { findUnique: bookingFindUnique },
    payment: { create: paymentCreate },
    transaction: { create: transactionCreate },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ payment: { create: paymentCreate }, transaction: { create: transactionCreate } }),
    ),
  },
}));

vi.mock('@/lib/auth/scope', () => ({
  getRequestScope: vi.fn(async () => null),
  relationPropertyWhere: vi.fn(() => ({})),
  isBlockedPair: vi.fn(async () => false),
}));

vi.mock('@/lib/notifications/create', () => ({
  createNotification: (...args: unknown[]) => createNotification(...args),
  safeNotify: async (fn: () => Promise<unknown>) => {
    try { return await fn(); } catch { return null; }
  },
  paymentPaidNotification: (input: unknown) => ({ type: 'payment_paid', ...Object(input) }),
  propertyScope: (propertyId: string, companyId: string | null | undefined) =>
    companyId ? { companyId, propertyId } : { companyId: null, propertyId },
}));

vi.mock('@/lib/automation/engine', () => ({
  runAutomation: (...args: unknown[]) => runAutomation(...args),
}));

import { POST } from '@/app/api/transactions/route';

function req(body: Record<string, unknown>) {
  return new Request('http://localhost/api/transactions', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  paymentCreate.mockClear();
  transactionCreate.mockClear();
  createNotification.mockClear();
  runAutomation.mockClear();
  bookingFindUnique.mockResolvedValue(null);
});

describe('POST /api/transactions — manual cash creates a Payment', () => {
  it('creates a paid, provider:manual Payment linked to the Transaction via sourcePaymentId', async () => {
    const res = await POST(
      req({
        type: 'revenue',
        amount: 500,
        propertyId: 'p1',
        ownerId: 'own1',
        bookingId: 'b1',
        description: 'دفعة نقدية',
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(paymentCreate).toHaveBeenCalledTimes(1);
    const paymentData = paymentCreate.mock.calls[0][0].data;
    expect(paymentData.status).toBe('paid');
    expect(paymentData.provider).toBe('manual');
    expect(paymentData.bookingId).toBe('b1');
    expect(paymentData.amount).toBe(50000); // 500 SAR -> halalas
    // Without this the row is indistinguishable from a card payment whose
    // method the gateway never reported.
    expect(paymentData.method).toBe('cash');

    expect(transactionCreate).toHaveBeenCalledTimes(1);
    const txData = transactionCreate.mock.calls[0][0].data;
    expect(txData.sourcePaymentId).toBe('pay-manual-1');
    expect(body.data.sourcePaymentId).toBe('pay-manual-1');
  });

  it('fires the same "payment received" notification + payment_completed automation an electronic payment gets', async () => {
    // settlePaidPayment cannot be reused for cash: the revenue Transaction is
    // already written inside the $transaction, so its idempotency insert would
    // hit the unique constraint and return BEFORE the notification/automation.
    // Cash therefore used to fire neither — silently skipping the
    // payment_completed rules (e.g. the WhatsApp thank-you).
    bookingFindUnique.mockResolvedValue({
      id: 'b1',
      unitId: 'u1',
      propertyId: 'p1',
      ownerId: 'own1',
      operatorId: 'op1',
      guestName: 'ضيف',
      guestPhone: '0500000000',
      guestEmail: null,
      source: 'manual',
      status: 'confirmed',
      checkIn: new Date('2026-09-01'),
      checkOut: new Date('2026-09-03'),
      totalAmount: 500,
      commission: 0,
      nightsCount: 2,
      guestsCount: 1,
      createdAt: new Date('2026-08-19'),
      unit: { property: { companyId: 'co1', ownerId: 'own1' } },
    });

    const res = await POST(
      req({ type: 'revenue', amount: 500, propertyId: 'p1', ownerId: 'own1', bookingId: 'b1' }),
    );

    expect(res.status).toBe(201);
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(createNotification.mock.calls[0][0]).toMatchObject({ type: 'payment_paid' });
    expect(runAutomation).toHaveBeenCalledTimes(1);
    expect(runAutomation.mock.calls[0][0]).toBe('payment_completed');
  });

  it('still records the transaction when the notification path throws', async () => {
    bookingFindUnique.mockRejectedValue(new Error('db down'));
    const res = await POST(
      req({ type: 'revenue', amount: 500, propertyId: 'p1', ownerId: 'own1', bookingId: 'b1' }),
    );
    expect(res.status).toBe(201);
    expect(transactionCreate).toHaveBeenCalledTimes(1);
  });

  it('does NOT create a Payment for a revenue transaction with no bookingId', async () => {
    const res = await POST(
      req({ type: 'revenue', amount: 500, propertyId: 'p1', ownerId: 'own1' }),
    );
    expect(res.status).toBe(201);
    expect(paymentCreate).not.toHaveBeenCalled();
    expect(transactionCreate).toHaveBeenCalledTimes(1);
  });

  it('does NOT create a Payment for a non-revenue transaction type (e.g. expense)', async () => {
    const res = await POST(
      req({ type: 'expense', amount: 200, propertyId: 'p1', ownerId: 'own1', bookingId: 'b1' }),
    );
    expect(res.status).toBe(201);
    expect(paymentCreate).not.toHaveBeenCalled();
    expect(transactionCreate).toHaveBeenCalledTimes(1);
  });

  it('does NOT create a Payment when amount is zero', async () => {
    const res = await POST(
      req({ type: 'revenue', amount: 0, propertyId: 'p1', ownerId: 'own1', bookingId: 'b1' }),
    );
    // amount 0 fails the missing_fields check (amount === undefined) is false here since 0 is defined,
    // so it proceeds but isBookingRevenue requires amount > 0 — falls through to plain transaction.create.
    expect(res.status).toBe(201);
    expect(paymentCreate).not.toHaveBeenCalled();
  });
});
