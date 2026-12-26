// VIORA — DELETE /api/bookings/[id] financial-records guard.
//
// Before this change, deleting a booking that already had paid Payment or
// Transaction rows silently orphaned them (the FK is ON DELETE SET NULL —
// the rows survive, but the link to this booking is gone with no record and
// no warning). Now the route blocks the delete (409) unless the caller
// explicitly passes ?force=true, after being shown the counts.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { bookingDelete, paymentCount, transactionCount, bookingFindUnique } = vi.hoisted(() => ({
  bookingDelete: vi.fn(async () => ({ id: 'b1' })),
  paymentCount: vi.fn(async () => 0),
  transactionCount: vi.fn(async () => 0),
  bookingFindUnique: vi.fn(async () => ({
    unitId: 'u1',
    property: { companyId: 'co1' },
  })),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    booking: { findUnique: bookingFindUnique, delete: bookingDelete },
    payment: { count: paymentCount },
    transaction: { count: transactionCount },
  },
}));

vi.mock('@/lib/auth/scope', () => ({
  getRequestScope: vi.fn(async () => ({ userId: 'u1', role: 'admin', companyId: 'co1', isAdmin: true, adminRole: null, isExecutor: false, isSupervisor: false })),
}));

vi.mock('@/lib/channels/push', () => ({
  pushUnitToAllChannels: vi.fn(async () => 0),
}));

vi.mock('@/lib/channel-manager/channex-sync', () => ({
  enqueueAvailabilitySync: vi.fn(async () => undefined),
}));

// PATCH-only dependencies — not exercised by DELETE tests, mocked so the
// route module resolves cleanly.
vi.mock('@/lib/availability', () => ({
  checkBookingConflict: vi.fn(),
  validateDates: vi.fn(),
  computeNights: vi.fn(),
}));
vi.mock('@/lib/automation/engine', () => ({
  runAutomation: vi.fn(),
  statusChangeTrigger: vi.fn(),
}));
vi.mock('@/lib/automation/cleaning', () => ({
  createCheckoutCleaningTask: vi.fn(),
}));
vi.mock('@/lib/payments/void', () => ({
  voidInitiatedPayments: vi.fn(async () => []),
  voidPaymentsWithProvider: vi.fn(async () => undefined),
}));
vi.mock('@/lib/data/mappers', () => ({
  mapBooking: (b: unknown) => b,
}));

import { DELETE } from '@/app/api/bookings/[id]/route';

function del(id: string, query = '') {
  return DELETE(new Request(`http://localhost/api/bookings/${id}${query}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  bookingDelete.mockClear();
  paymentCount.mockReset().mockResolvedValue(0);
  transactionCount.mockReset().mockResolvedValue(0);
});

describe('DELETE /api/bookings/[id] — financial-records guard', () => {
  it('deletes freely when there are no financial records', async () => {
    const res = await del('b1');
    expect(res.status).toBe(200);
    expect(bookingDelete).toHaveBeenCalledTimes(1);
  });

  it('blocks deletion (409) when a paid Payment exists, without deleting', async () => {
    paymentCount.mockResolvedValue(2);
    const res = await del('b1');
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error).toBe('booking_has_financial_records');
    expect(body.paidPayments).toBe(2);
    expect(body.transactions).toBe(0);
    expect(bookingDelete).not.toHaveBeenCalled();
  });

  it('blocks deletion when only a Transaction exists (e.g. legacy manual cash entry with no backing Payment)', async () => {
    transactionCount.mockResolvedValue(1);
    const res = await del('b1');
    expect(res.status).toBe(409);
    expect(bookingDelete).not.toHaveBeenCalled();
  });

  it('bypasses the guard with ?force=true', async () => {
    paymentCount.mockResolvedValue(3);
    transactionCount.mockResolvedValue(5);
    const res = await del('b1', '?force=true');
    expect(res.status).toBe(200);
    expect(bookingDelete).toHaveBeenCalledTimes(1);
    // force=true should skip the count queries entirely.
    expect(paymentCount).not.toHaveBeenCalled();
    expect(transactionCount).not.toHaveBeenCalled();
  });
});
