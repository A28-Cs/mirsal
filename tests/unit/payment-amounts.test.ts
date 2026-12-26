// VIORA — resolveAmountMinor: what a payment link actually collects.
//
// A link is always ONE payment for the outstanding balance. The case that
// matters is a booking that has already been paid against: charging the TOTAL
// again would be a guaranteed overpayment (the bug behind the old
// "كامل المبلغ" button), so the balance is the only answer.

import { describe, it, expect } from 'vitest';
import { summarizeBookingPayments, resolveAmountMinor } from '@/lib/payments/amounts';

/** A 200 SAR booking with the given paid rows (halalas). */
const summaryFor = (...paidMinor: number[]) =>
  summarizeBookingPayments(
    200,
    paidMinor.map((amount) => ({ amount, status: 'paid' })),
  );

describe('summarizeBookingPayments', () => {
  it('counts only paid rows — an initiated link is not money', () => {
    const s = summarizeBookingPayments(200, [
      { amount: 5000, status: 'paid' },
      { amount: 15000, status: 'initiated' },
      { amount: 1000, status: 'failed' },
    ]);
    expect(s.totalMinor).toBe(20000);
    expect(s.paidMinor).toBe(5000);
    expect(s.remainingMinor).toBe(15000);
    expect(s.overpaidMinor).toBe(0);
  });

  it('reports an overpayment separately, since remaining clamps to zero', () => {
    const s = summaryFor(25000);
    expect(s.remainingMinor).toBe(0);
    expect(s.overpaidMinor).toBe(5000);
  });
});

describe('resolveAmountMinor', () => {
  it('charges the whole total on an untouched booking', () => {
    expect(resolveAmountMinor(summaryFor())).toBe(20000);
  });

  it('charges only the balance after a partial payment, never the total again', () => {
    expect(resolveAmountMinor(summaryFor(5000))).toBe(15000);
    expect(resolveAmountMinor(summaryFor(19000))).toBe(1000);
  });

  it('has nothing left to charge on a fully-paid booking', () => {
    expect(resolveAmountMinor(summaryFor(20000))).toBeNull();
  });

  it('has nothing left to charge on an overpaid booking', () => {
    expect(resolveAmountMinor(summaryFor(25000))).toBeNull();
  });

  it('takes an explicit custom amount and rejects zero', () => {
    expect(resolveAmountMinor(summaryFor(), 1234)).toBe(1234);
    expect(resolveAmountMinor(summaryFor(), 0)).toBeNull();
  });

  it('falls back to the balance when no custom amount is given', () => {
    expect(resolveAmountMinor(summaryFor(5000), undefined)).toBe(15000);
  });
});
