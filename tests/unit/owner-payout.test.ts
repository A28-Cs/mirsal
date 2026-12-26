import { describe, it, expect } from 'vitest';
import {
  selectRule,
  commissionFromRule,
  computeCommissions,
  computeBookingPayouts,
  ownerBalances,
  buildOwnerStatement,
} from '@/lib/finance/owner-payout';
import type { Booking, CommissionRule, Transaction, Property, Unit, User } from '@/types';

function booking(over: Partial<Booking> = {}): Booking {
  return {
    id: 'b1', unitId: 'u1', propertyId: 'p1', ownerId: 'o1', operatorId: 'op1',
    guestName: 'ضيف', guestPhone: '', source: 'direct', status: 'confirmed',
    checkIn: '2026-01-10', checkOut: '2026-01-13', totalAmount: 1000, commission: 0,
    nightsCount: 3, createdAt: '2026-01-01',
    ...over,
  } as Booking;
}
function rule(over: Partial<CommissionRule> = {}): CommissionRule {
  return {
    id: 'r1', name: 'قاعدة', basis: 'percentage', rate: 10, flatAmount: 0,
    priority: 0, isActive: true, createdAt: '2026-01-01',
    ...over,
  } as CommissionRule;
}

describe('commission engine', () => {
  it('percentage vs flat basis', () => {
    expect(commissionFromRule(rule({ basis: 'percentage', rate: 12.5 }), 1000)).toBe(125);
    expect(commissionFromRule(rule({ basis: 'flat', flatAmount: 200 }), 1000)).toBe(200);
  });

  it('selects most specific + highest priority rule', () => {
    const wildcard = rule({ id: 'w', rate: 5 });
    const ownerRule = rule({ id: 'own', ownerId: 'o1', rate: 15 });
    const chosen = selectRule([wildcard, ownerRule], booking());
    expect(chosen?.id).toBe('own');
  });

  it('falls back to booking.commission when no rule matches', () => {
    const c = computeCommissions([booking({ commission: 77 })], [rule({ ownerId: 'other' })]);
    expect(c[0].commission).toBe(77);
    expect(c[0].fromRule).toBe(false);
  });

  it('ignores inactive rules', () => {
    expect(selectRule([rule({ isActive: false })], booking())).toBeNull();
  });
});

describe('payouts & balances', () => {
  it('netPayable = gross - commission - expenses (never below 0)', () => {
    const tx: Transaction[] = [
      { id: 't1', type: 'expense', amount: 100, bookingId: 'b1', ownerId: 'o1', date: '2026-01-11', description: '' } as Transaction,
    ];
    const payouts = computeBookingPayouts({
      bookings: [booking({ totalAmount: 1000 })],
      rules: [rule({ rate: 10 })],
      transactions: tx,
    });
    expect(payouts[0].gross).toBe(1000);
    expect(payouts[0].commission).toBe(100);
    expect(payouts[0].expenses).toBe(100);
    expect(payouts[0].netPayable).toBe(800);
  });

  it('excludes cancelled bookings from payout', () => {
    const payouts = computeBookingPayouts({
      bookings: [booking({ status: 'cancelled' })],
      rules: [], transactions: [],
    });
    expect(payouts).toHaveLength(0);
  });

  it('aggregates balance due (unpaid) vs paid out', () => {
    const payouts = computeBookingPayouts({
      bookings: [booking({ id: 'b1' }), booking({ id: 'b2' })],
      rules: [rule({ rate: 0 })],
      transactions: [],
      accounts: [{ id: 'a1', ownerId: 'o1', bookingId: 'b1', propertyId: 'p1', grossAmount: 1000, commission: 0, expenses: 0, netPayable: 1000, paidOut: true, createdAt: '' }] as never,
    });
    const bal = ownerBalances(payouts).get('o1')!;
    expect(bal.paidOut).toBe(1000);
    expect(bal.balanceDue).toBe(1000);
    expect(bal.netPayable).toBe(2000);
  });
});

describe('owner statement scoping', () => {
  const props: Property[] = [{ id: 'p1', nameAr: 'برج' } as Property];
  const units: Unit[] = [{ id: 'u1', unitNumber: '101', propertyId: 'p1' } as Unit];
  const owner: User = { id: 'o1', name: 'مالك', email: 'o@x.sa', phone: '05' } as User;

  it('includes only the selected owner and honors the date window', () => {
    const st = buildOwnerStatement({
      owner,
      bookings: [
        booking({ id: 'b1', ownerId: 'o1', checkIn: '2026-01-10' }),
        booking({ id: 'b2', ownerId: 'o2', checkIn: '2026-01-10' }),
        booking({ id: 'b3', ownerId: 'o1', checkIn: '2026-05-10' }),
      ],
      rules: [rule({ rate: 10 })],
      transactions: [], properties: props, units,
      from: '2026-01-01', to: '2026-01-31',
    });
    expect(st.lines).toHaveLength(1);
    expect(st.lines[0].bookingId).toBe('b1');
    expect(st.ownerId).toBe('o1');
  });
});
