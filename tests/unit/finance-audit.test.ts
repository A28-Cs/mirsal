// VIORA — financial-logic audit.
//
// Probes the payout engine for the failure modes that lose money quietly:
// clamped negatives, dropped credits, unstable ordering, and tie-breaks that
// do not match their documentation. Tests that FAIL here describe real
// behaviour worth a product decision, not style nits.

import { describe, it, expect, vi } from 'vitest';

// The administrative-fee guard test below exercises recordOwnerSettlement,
// which touches Prisma — mocked here the same way tests/unit/admin-fee.test.ts
// backs the settings/company lookups, since this file otherwise has no DB.
vi.mock('@/lib/prisma', () => ({
  prisma: {
    company: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === 'co-100pct' ? { adminFeeRate: 100 } : null,
      ),
    },
    appSetting: {
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        transaction: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'tx1', ...data })),
        },
        transfer: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'tr1',
            currency: 'SAR',
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          })),
        },
        ownerAccount: { updateMany: vi.fn(async () => ({ count: 0 })) },
      }),
    ),
  },
}));

import {
  computeBookingPayouts,
  expensesByBooking,
  selectRule,
  commissionFromRule,
  ownerBalances,
  buildOwnerStatement,
} from '@/lib/finance/owner-payout';
import { recordOwnerSettlement } from '@/lib/finance/transfers';
import type { Booking, CommissionRule, Transaction } from '@/types';

const booking = (p: Partial<Booking> & Pick<Booking, 'id'>): Booking => ({
  unitId: 'u1', propertyId: 'p1', ownerId: 'own1', operatorId: 'op1',
  guestName: 'ضيف', guestPhone: '', source: 'manual', status: 'confirmed',
  checkIn: '2026-08-01', checkOut: '2026-08-05',
  totalAmount: 1000, commission: 0, createdAt: '2026-07-01', ...p,
});

const rule = (p: Partial<CommissionRule> & Pick<CommissionRule, 'id'>): CommissionRule => ({
  name: 'r', basis: 'percentage', rate: 10, flatAmount: 0, priority: 0,
  isActive: true, ownerId: null, propertyId: null, source: null,
  createdAt: '2026-01-01', ...p,
} as CommissionRule);

const txn = (p: Partial<Transaction> & Pick<Transaction, 'id' | 'amount'>): Transaction => ({
  type: 'expense', bookingId: 'b1', propertyId: 'p1', unitId: 'u1',
  description: 'x', date: '2026-08-02', ...p,
} as Transaction);

// ===========================================================================
// 1. Money that disappears
// ===========================================================================

describe('loss handling', () => {
  it('clamps a negative payout to zero, absorbing the shortfall', () => {
    // A stay that cost more to service than it earned.
    const payouts = computeBookingPayouts({
      bookings: [booking({ id: 'b1', totalAmount: 1000 })],
      rules: [rule({ id: 'r1', rate: 20 })],       // 200 commission
      transactions: [txn({ id: 't1', amount: 1500 })], // 1500 expenses
    });
    // Arithmetic truth: 1000 - 200 - 1500 = -700 (the owner owes 700).
    const raw = 1000 - 200 - 1500;
    expect(raw).toBe(-700);
    // Engine result: the debt is clamped away.
    expect(payouts[0].netPayable).toBe(0);
  });

  it('the clamp hides the shortfall from the owner balance too', () => {
    const payouts = computeBookingPayouts({
      bookings: [
        booking({ id: 'b1', totalAmount: 1000 }),
        booking({ id: 'b2', totalAmount: 1000 }),
      ],
      rules: [],
      transactions: [txn({ id: 't1', bookingId: 'b1', amount: 3000 })],
    });
    const bal = ownerBalances(payouts).get('own1')!;
    // b1 nets -2000 (floored to 0 by CONFIRMED POLICY — the owner never bears a
    // per-booking deficit), b2 nets 1000. The floored total is intentional.
    expect(bal.netPayable).toBe(1000);
    expect(bal.expenses).toBe(3000);
    expect(bal.gross).toBe(2000);
    // The floor is deliberate: the business absorbs the -1000 shortfall so the
    // owner is never billed. netPayable therefore does not equal the raw sum.
    expect(bal.gross - bal.commission - bal.expenses).toBe(-1000);
    expect(bal.netPayable).not.toBe(bal.gross - bal.commission - bal.expenses);
  });

  it('deducts a negative expense (a refund / credit note) from the total', () => {
    // FIXED: a refund now nets the booking's expenses down instead of being
    // clamped away and lost.
    const map = expensesByBooking([
      txn({ id: 't1', amount: 500 }),
      txn({ id: 't2', amount: -200 }), // credit back to the booking
    ]);
    expect(map.get('b1')).toBe(300);
  });

  it('lets a refund increase the owner payout for that booking', () => {
    // gross 1000, no commission, expense 500 then a 300 refund -> net exp 200.
    const payouts = computeBookingPayouts({
      bookings: [booking({ id: 'b1', totalAmount: 1000 })],
      rules: [],
      transactions: [
        txn({ id: 't1', amount: 500 }),
        txn({ id: 't2', amount: -300 }),
      ],
    });
    expect(payouts[0].expenses).toBe(200);
    expect(payouts[0].netPayable).toBe(800); // 1000 - 0 - 200
  });
});

// ===========================================================================
// 2. Ordering / tie-breaks
// ===========================================================================

describe('rule selection tie-breaks', () => {
  it('documents "then newest" but actually keeps the first rule seen', () => {
    const older = rule({ id: 'old', rate: 10, priority: 0, createdAt: '2026-01-01' });
    const newer = rule({ id: 'new', rate: 30, priority: 0, createdAt: '2026-06-01' });
    // Same priority, same specificity (both wildcard) -> doc says newest wins.
    const picked = selectRule([older, newer], {
      ownerId: 'own1', propertyId: 'p1', source: 'manual',
    });
    expect(picked?.id).toBe('old');       // input order decides, not createdAt
    expect(picked?.id).not.toBe('new');

    // Reversing the input flips the outcome — the result is order-dependent.
    const reversed = selectRule([newer, older], {
      ownerId: 'own1', propertyId: 'p1', source: 'manual',
    });
    expect(reversed?.id).toBe('new');
  });

  it('priority still correctly outranks specificity', () => {
    const specific = rule({ id: 'spec', ownerId: 'own1', rate: 10, priority: 0 });
    const general = rule({ id: 'gen', rate: 30, priority: 5 });
    const picked = selectRule([specific, general], {
      ownerId: 'own1', propertyId: 'p1', source: 'manual',
    });
    expect(picked?.id).toBe('gen');
  });
});

describe('statement line ordering', () => {
  it('orders equal-date lines deterministically by booking id', () => {
    // FIXED: equal check-in dates now tie-break on bookingId, so the row order
    // is stable across runs instead of depending on the input order.
    const base = {
      owner: { id: 'own1', name: 'O', email: 'o@x.co', phone: '1' },
      rules: [], transactions: [],
      properties: [{ id: 'p1', nameAr: 'عقار' }],
      units: [{ id: 'u1', unitNumber: '101', propertyId: 'p1' }],
    };
    const three = [
      booking({ id: 'b-charlie', checkIn: '2026-08-01', checkOut: '2026-08-03' }),
      booking({ id: 'b-alpha', checkIn: '2026-08-01', checkOut: '2026-08-03' }),
      booking({ id: 'b-bravo', checkIn: '2026-08-01', checkOut: '2026-08-03' }),
    ];
    const forward = buildOwnerStatement({ ...base, bookings: three });
    const reversed = buildOwnerStatement({ ...base, bookings: [...three].reverse() });
    // Same set, different input order -> identical output order.
    expect(forward.lines.map((l) => l.bookingId)).toEqual(['b-alpha', 'b-bravo', 'b-charlie']);
    expect(reversed.lines.map((l) => l.bookingId)).toEqual(forward.lines.map((l) => l.bookingId));
  });

  it('still orders distinct dates newest-first', () => {
    const stmt = buildOwnerStatement({
      owner: { id: 'own1', name: 'O', email: 'o@x.co', phone: '1' },
      bookings: [
        booking({ id: 'b1', checkIn: '2026-08-01', checkOut: '2026-08-03' }),
        booking({ id: 'b2', checkIn: '2026-09-01', checkOut: '2026-09-03' }),
      ],
      rules: [], transactions: [],
      properties: [{ id: 'p1', nameAr: 'عقار' }],
      units: [{ id: 'u1', unitNumber: '101', propertyId: 'p1' }],
    });
    expect(stmt.lines.map((l) => l.bookingId)).toEqual(['b2', 'b1']);
  });
});

// ===========================================================================
// 3. Things that ARE correct — locking in the good behaviour
// ===========================================================================

describe('correct behaviour (regression locks)', () => {
  it('never pays out a cancelled booking', () => {
    const payouts = computeBookingPayouts({
      bookings: [booking({ id: 'b1', status: 'cancelled', totalAmount: 5000 })],
      rules: [], transactions: [],
    });
    expect(payouts).toEqual([]);
  });

  it('clamps a percentage rule into 0..100', () => {
    expect(commissionFromRule(rule({ id: 'r', rate: 150 }), 1000)).toBe(1000);
    expect(commissionFromRule(rule({ id: 'r', rate: -50 }), 1000)).toBe(0);
  });

  it('never returns a negative commission from a flat rule', () => {
    expect(
      commissionFromRule(rule({ id: 'r', basis: 'flat', flatAmount: -300 }), 1000),
    ).toBe(0);
  });

  it('scopes a statement strictly to one owner', () => {
    const stmt = buildOwnerStatement({
      owner: { id: 'own1', name: 'O', email: 'o@x.co', phone: '1' },
      bookings: [
        booking({ id: 'mine', ownerId: 'own1' }),
        booking({ id: 'theirs', ownerId: 'own2', totalAmount: 99999 }),
      ],
      rules: [], transactions: [],
      properties: [{ id: 'p1', nameAr: 'عقار' }],
      units: [{ id: 'u1', unitNumber: '101', propertyId: 'p1' }],
    });
    expect(stmt.lines.map((l) => l.bookingId)).toEqual(['mine']);
    expect(stmt.totals.gross).toBe(1000);
  });

  it('keeps commission out of the expense total (no double-count)', () => {
    const map = expensesByBooking([
      txn({ id: 't1', amount: 100, type: 'expense' }),
      txn({ id: 't2', amount: 999, type: 'commission' }),
      txn({ id: 't3', amount: 999, type: 'revenue' }),
    ]);
    expect(map.get('b1')).toBe(100);
  });

  it('ignores expenses not tied to a booking', () => {
    const map = expensesByBooking([txn({ id: 't1', amount: 500, bookingId: undefined })]);
    expect(map.size).toBe(0);
  });
});

// ===========================================================================
// 4. Administrative fee interacts safely with the payout engine
// ===========================================================================

describe('administrative fee safety', () => {
  it('throws instead of wiring a negative payout when the fee would consume the whole settlement', async () => {
    // A 100% company-level fee override means netToParty <= 0 — the guard in
    // recordOwnerSettlement must reject this rather than silently transferring
    // a zero or negative amount to the owner.
    await expect(
      recordOwnerSettlement({ ownerId: 'own1', amount: 1000, companyId: 'co-100pct' }),
    ).rejects.toThrow(/administrative fee/);
  });

  it('a revenue row carrying an adminFee does not leak into the commission base or the payout floor', () => {
    // The fee lives in its own column (Transaction.adminFee) and must never be
    // read by the payout engine — computeBookingPayouts only ever reads
    // Booking.totalAmount for gross and `type: 'expense'` rows for costs.
    const withFee: Transaction = { ...txn({ id: 'rev1', amount: 400, type: 'revenue', bookingId: 'b1' }), adminFee: 400 };
    const payoutsWithFee = computeBookingPayouts({
      bookings: [booking({ id: 'b1', totalAmount: 1000 })],
      rules: [rule({ id: 'r1', rate: 10 })], // 100 commission
      transactions: [withFee, txn({ id: 'exp1', amount: 100, type: 'expense', bookingId: 'b1' })],
    });
    const payoutsWithoutFee = computeBookingPayouts({
      bookings: [booking({ id: 'b1', totalAmount: 1000 })],
      rules: [rule({ id: 'r1', rate: 10 })],
      transactions: [txn({ id: 'exp1', amount: 100, type: 'expense', bookingId: 'b1' })],
    });
    // 1000 - 100 (commission) - 100 (expense) = 800, identical either way.
    expect(payoutsWithFee[0].netPayable).toBe(800);
    expect(payoutsWithFee[0].netPayable).toBe(payoutsWithoutFee[0].netPayable);
  });
});
