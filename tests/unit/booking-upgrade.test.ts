import { describe, it, expect } from 'vitest';
import { computeNights, checkBookingConflict } from '@/lib/availability';
import type { Booking } from '@/types';

const base: Omit<Booking, 'id' | 'unitId' | 'checkIn' | 'checkOut'> = {
  propertyId: 'p1', ownerId: 'o1', operatorId: 'op1',
  guestName: 'G', guestPhone: '', source: 'manual', status: 'confirmed',
  totalAmount: 0, commission: 0, createdAt: '2026-01-01',
};

describe('computeNights', () => {
  it('counts whole nights', () => {
    expect(computeNights('2026-07-10', '2026-07-13')).toBe(3);
  });
  it('returns 0 for invalid/empty ranges', () => {
    expect(computeNights('', '2026-07-13')).toBe(0);
    expect(computeNights('2026-07-13', '2026-07-10')).toBe(0);
  });
});

describe('transfer conflict check uses the TARGET unit', () => {
  const bookings: Booking[] = [
    { ...base, id: 'b1', unitId: 'unitA', checkIn: '2026-07-10', checkOut: '2026-07-15' },
    { ...base, id: 'b2', unitId: 'unitB', checkIn: '2026-07-12', checkOut: '2026-07-14' },
  ];
  it('flags a clash on the destination unit', () => {
    // Moving b1 to unitB for its full duration overlaps b2 -> must conflict.
    const r = checkBookingConflict(bookings, {
      unitId: 'unitB', checkIn: '2026-07-10', checkOut: '2026-07-15', ignoreBookingId: 'b1',
    });
    expect(r.hasConflict).toBe(true);
  });
  it('allows the move when the destination is free', () => {
    const r = checkBookingConflict(bookings, {
      unitId: 'unitB', checkIn: '2026-07-20', checkOut: '2026-07-22', ignoreBookingId: 'b1',
    });
    expect(r.hasConflict).toBe(false);
  });
});
