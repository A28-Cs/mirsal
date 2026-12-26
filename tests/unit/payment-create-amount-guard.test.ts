// VIORA — createPaymentLinkForBooking: the explicit-amount guard.
//
// `amount` omitted means "charge the outstanding balance" (the default for a
// single-payment link). An `amount` that IS provided but isn't a valid
// positive number used to fall through to that same default instead of being
// rejected — so `{amount: 0}` (an integration miscomputing a balance, or a
// stray falsy value) silently minted a full-balance charge rather than
// failing with a clear error, same as the old `{type:'custom', amount:0}`
// request used to.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { bookingFindUnique, paymentFindMany } = vi.hoisted(() => ({
  bookingFindUnique: vi.fn(),
  paymentFindMany: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    booking: { findUnique: bookingFindUnique },
    payment: { findMany: paymentFindMany },
  },
}));

import { createPaymentLinkForBooking } from '@/lib/payments/create';

const booking = {
  id: 'b1',
  totalAmount: 1000, // 1000 SAR = 100000 halalas
  guestName: 'ضيف تجريبي',
  guestPhone: '+966501234567',
  guestEmail: null,
  propertyId: 'p1',
  unit: {
    unitNumber: '101',
    property: { nameAr: 'عقار تجريبي', companyId: 'c1', ownerId: 'own1' },
  },
};

describe('createPaymentLinkForBooking — explicit amount guard', () => {
  beforeEach(() => {
    bookingFindUnique.mockReset().mockResolvedValue(booking);
    paymentFindMany.mockReset().mockResolvedValue([]); // nothing paid yet
  });

  it('rejects an explicit amount of 0 instead of defaulting to the full balance', async () => {
    const result = await createPaymentLinkForBooking({ bookingId: 'b1', amount: 0 });
    expect(result).toEqual({ ok: false, error: 'invalid_amount', status: 400 });
  });

  it('rejects a negative explicit amount', async () => {
    const result = await createPaymentLinkForBooking({ bookingId: 'b1', amount: -500 });
    expect(result).toEqual({ ok: false, error: 'invalid_amount', status: 400 });
  });

  it('rejects a non-finite explicit amount', async () => {
    const result = await createPaymentLinkForBooking({ bookingId: 'b1', amount: NaN });
    expect(result).toEqual({ ok: false, error: 'invalid_amount', status: 400 });
  });
});
