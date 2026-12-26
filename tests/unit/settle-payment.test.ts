// VIORA — settlePaidPayment() idempotency.
//
// The revenue-Transaction insert used to be a findFirst-then-create
// check-then-act (a race under concurrent webhook retries). It is now a
// direct insert against a DB-unique column (Transaction.sourcePaymentId),
// with the unique-violation swallowed as "already settled by someone else".
// These tests simulate that race at the mock-prisma layer: the first
// transaction.create() call succeeds, the second throws P2002.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';

const { paymentRow, transactionCreate, createNotification, runAutomation } = vi.hoisted(() => ({
  paymentRow: {
    id: 'pay1',
    status: 'paid',
    type: 'full',
    amount: 50000, // 500 SAR in halalas
    currency: 'SAR',
    subscriptionId: null,
    paidAt: new Date('2026-08-01T00:00:00Z'),
    company: null,
    booking: {
      id: 'b1',
      guestName: 'ضيف تجريبي',
      ownerId: 'own1',
      propertyId: 'p1',
      unitId: 'u1',
      unit: { property: { companyId: null } },
    },
  },
  transactionCreate: vi.fn(),
  createNotification: vi.fn(async (..._args: unknown[]) => ({ id: 'n1' })),
  runAutomation: vi.fn(async (..._args: unknown[]) => 0),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: {
      findUnique: vi.fn(async () => paymentRow),
    },
    transaction: {
      create: transactionCreate,
    },
    company: { findUnique: vi.fn(async () => null) },
    appSetting: { findUnique: vi.fn(async () => null) },
    user: { findUnique: vi.fn(async () => ({ name: 'مالك تجريبي' })) },
    property: { findUnique: vi.fn(async () => null) },
    booking: { findUnique: vi.fn(async () => null) },
  },
}));

vi.mock('@/lib/notifications/create', () => ({
  createNotification: (...args: unknown[]) => createNotification(...args),
  safeNotify: async (fn: () => Promise<unknown>) => {
    try {
      return await fn();
    } catch {
      return null;
    }
  },
  paymentPaidNotification: (input: unknown) => ({ type: 'payment_paid', ...Object(input) }),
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

import { settlePaidPayment } from '@/lib/payments/settle';

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`sourcePaymentId`)', {
    code: 'P2002',
    clientVersion: '6.19.3',
  });
}

beforeEach(() => {
  transactionCreate.mockReset();
  createNotification.mockClear();
  runAutomation.mockClear();
});

describe('settlePaidPayment idempotency', () => {
  it('records the revenue transaction, notifies, and fires automation on the winning call', async () => {
    transactionCreate.mockResolvedValueOnce({ id: 'tx1', sourcePaymentId: 'pay1' });

    await settlePaidPayment('pay1');

    expect(transactionCreate).toHaveBeenCalledTimes(1);
    expect(transactionCreate.mock.calls[0][0].data.sourcePaymentId).toBe('pay1');
    expect(transactionCreate.mock.calls[0][0].data.bookingId).toBe('b1');
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(runAutomation).toHaveBeenCalledTimes(1);
    expect(runAutomation).toHaveBeenCalledWith('payment_completed', expect.objectContaining({ id: 'b1' }));
  });

  it('swallows a concurrent duplicate insert (P2002) without double-notifying or double-firing automation', async () => {
    transactionCreate.mockRejectedValueOnce(uniqueViolation());

    await expect(settlePaidPayment('pay1')).resolves.toBeUndefined();

    expect(transactionCreate).toHaveBeenCalledTimes(1);
    expect(createNotification).not.toHaveBeenCalled();
    expect(runAutomation).not.toHaveBeenCalled();
  });

  it('re-throws-as-logged (does not crash) on a non-unique-violation DB error, and still skips notify/automation', async () => {
    transactionCreate.mockRejectedValueOnce(new Error('connection reset'));

    await expect(settlePaidPayment('pay1')).resolves.toBeUndefined();

    expect(createNotification).not.toHaveBeenCalled();
    expect(runAutomation).not.toHaveBeenCalled();
  });
});
