// VIORA — overpayment reconciliation.
//
// summarizeBookingPayments.remainingMinor clamps to 0 and hides an overpay
// (e.g. a booking discounted AFTER it was already paid in full). overpaidMinor
// surfaces that instead. PATCH /api/bookings/[id] additionally returns a
// one-time `paymentWarning` in its response when an edit just caused this.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { summarizeBookingPayments } from '@/lib/payments/amounts';

describe('summarizeBookingPayments — overpaidMinor', () => {
  it('is 0 when paid is at or under the total', () => {
    expect(summarizeBookingPayments(1000, [{ amount: 100000, status: 'paid' }]).overpaidMinor).toBe(0);
    expect(summarizeBookingPayments(1000, [{ amount: 50000, status: 'paid' }]).overpaidMinor).toBe(0);
  });

  it('is positive when paid exceeds a (possibly just-lowered) total, while remainingMinor stays clamped at 0', () => {
    // Paid in full at 1000 SAR, then the booking was discounted to 700.
    const summary = summarizeBookingPayments(700, [{ amount: 100000, status: 'paid' }]);
    expect(summary.remainingMinor).toBe(0); // hides it
    expect(summary.overpaidMinor).toBe(30000); // 300 SAR overpaid, in halalas
  });

  it('ignores non-paid payments entirely', () => {
    const summary = summarizeBookingPayments(500, [
      { amount: 100000, status: 'initiated' },
      { amount: 100000, status: 'failed' },
    ]);
    expect(summary.paidMinor).toBe(0);
    expect(summary.overpaidMinor).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/bookings/[id] — paymentWarning surfacing
// ---------------------------------------------------------------------------

const { bookingFindUnique, bookingUpdate, paymentFindMany } = vi.hoisted(() => ({
  bookingFindUnique: vi.fn(async () => ({
    id: 'b1',
    checkIn: new Date('2026-08-01'),
    checkOut: new Date('2026-08-05'),
    unitId: 'u1',
    propertyId: 'p1',
    totalAmount: 1000,
    status: 'confirmed',
    property: { companyId: 'co1' },
  })),
  bookingUpdate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'b1',
    checkIn: new Date('2026-08-01'),
    checkOut: new Date('2026-08-05'),
    unitId: 'u1',
    propertyId: 'p1',
    guestName: 'ضيف',
    guestPhone: '',
    source: 'manual',
    status: 'confirmed',
    totalAmount: 1000,
    commission: 0,
    createdAt: new Date(),
    ...data,
  })),
  paymentFindMany: vi.fn(async () => [{ amount: 100000, status: 'paid' }]), // 1000 SAR already paid
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    booking: { findUnique: bookingFindUnique, update: bookingUpdate },
    payment: { findMany: paymentFindMany },
    unit: { findUnique: vi.fn(async () => ({ id: 'u1', propertyId: 'p1', pricePerNight: 200 })) },
  },
}));

vi.mock('@/lib/auth/scope', () => ({
  getRequestScope: vi.fn(async () => ({ userId: 'u1', role: 'admin', companyId: 'co1', isAdmin: true, adminRole: null, isExecutor: false, isSupervisor: false })),
}));

vi.mock('@/lib/availability', () => ({
  checkBookingConflict: vi.fn(() => ({ hasConflict: false })),
  validateDates: vi.fn(() => null),
  computeNights: vi.fn(() => 4),
}));
vi.mock('@/lib/automation/engine', () => ({
  runAutomation: vi.fn(async () => 0),
  statusChangeTrigger: vi.fn(() => null),
}));
vi.mock('@/lib/automation/cleaning', () => ({
  createCheckoutCleaningTask: vi.fn(async () => null),
}));
vi.mock('@/lib/channels/push', () => ({
  pushUnitToAllChannels: vi.fn(async () => 0),
}));
vi.mock('@/lib/channel-manager/channex-sync', () => ({
  enqueueAvailabilitySync: vi.fn(async () => undefined),
}));
vi.mock('@/lib/payments/void', () => ({
  voidInitiatedPayments: vi.fn(async () => []),
  voidPaymentsWithProvider: vi.fn(async () => undefined),
}));

import { PATCH } from '@/app/api/bookings/[id]/route';

function patch(id: string, body: Record<string, unknown>) {
  return PATCH(new Request(`http://localhost/api/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  bookingUpdate.mockClear();
  paymentFindMany.mockClear();
});

describe('PATCH /api/bookings/[id] — paymentWarning', () => {
  it('flags a real overpay when the new total drops below what is already paid', async () => {
    const res = await patch('b1', { totalAmount: 700 });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.paymentWarning).toEqual({ totalMinor: 70000, paidMinor: 100000, overpaidMinor: 30000 });
  });

  it('does not flag anything when the total is unchanged', async () => {
    const res = await patch('b1', { notes: 'ملاحظة' });
    const body = await res.json();
    expect(body.data.paymentWarning).toBeUndefined();
    expect(paymentFindMany).not.toHaveBeenCalled();
  });

  it('reports paymentWarning: null when the total changed but is still >= paid', async () => {
    const res = await patch('b1', { totalAmount: 1500 });
    const body = await res.json();
    expect(body.data.paymentWarning).toBeNull();
  });
});
