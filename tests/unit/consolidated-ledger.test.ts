// VIORA — consolidated ledger engine.
//
// The DB-backed path (getOwnerLedger / recordOwnerSettlement / owner scoping)
// is verified end to end against the real database in the session's e2e run.
// These tests lock the PURE core that turns a pile of transactions into a
// running-balance statement — the sign convention and the running sum, where a
// wrong sign silently mis-states what the business owes an owner.

import { describe, it, expect } from 'vitest';
import {
  buildConsolidatedLedger,
  signedDelta,
} from '@/lib/finance/consolidated-ledger';
import type { Transaction, TransactionType } from '@/types';

const t = (
  id: string, type: TransactionType, amount: number, date: string,
  extra: Partial<Transaction> = {},
): Transaction => ({
  id, type, amount, date, description: 'x', category: 'c',
  createdAt: date, ...extra,
});

describe('signedDelta — the sign convention', () => {
  it('adds revenue and subtracts costs stored as magnitudes', () => {
    expect(signedDelta({ type: 'revenue', amount: 1000 })).toBe(1000);
    expect(signedDelta({ type: 'expense', amount: 300 })).toBe(-300);
    expect(signedDelta({ type: 'commission', amount: 150 })).toBe(-150);
  });

  it('treats an accidentally-negative cost magnitude consistently', () => {
    // -|amount| means a stray negative can never flip a cost into income.
    expect(signedDelta({ type: 'expense', amount: -300 })).toBe(-300);
    expect(signedDelta({ type: 'commission', amount: -150 })).toBe(-150);
  });

  it('respects the caller-provided sign for settlements and adjustments', () => {
    expect(signedDelta({ type: 'settlement', amount: -5000 })).toBe(-5000);
    expect(signedDelta({ type: 'adjustment', amount: 250 })).toBe(250);
    expect(signedDelta({ type: 'adjustment', amount: -250 })).toBe(-250);
    expect(signedDelta({ type: 'corrective_entry', amount: -80 })).toBe(-80);
    expect(signedDelta({ type: 'transfer', amount: 400 })).toBe(400);
  });
});

describe('running balance', () => {
  const rows = [
    t('a', 'revenue', 10000, '2035-01-05'),
    t('b', 'commission', 1500, '2035-01-06'),
    t('c', 'expense', 500, '2035-01-07'),
    t('d', 'revenue', 4000, '2035-01-20'),
  ];

  it('folds deltas into a correct closing balance', () => {
    const l = buildConsolidatedLedger({ scope: 'company', transactions: rows });
    expect(l.closingBalance).toBe(12000); // 10000 -1500 -500 +4000
    expect(l.lines[l.lines.length - 1].balance).toBe(12000);
  });

  it('reports each line balance AFTER its own delta', () => {
    const l = buildConsolidatedLedger({ scope: 'company', transactions: rows });
    expect(l.lines.map((x) => x.balance)).toEqual([10000, 8500, 8000, 12000]);
  });

  it('summarises totals by type', () => {
    const s = buildConsolidatedLedger({ scope: 'company', transactions: rows }).summary;
    expect(s.totalRevenue).toBe(14000);
    expect(s.totalCommissions).toBe(1500);
    expect(s.totalExpenses).toBe(500);
    expect(s.entryCount).toBe(4);
  });

  it('carries an opening balance into a windowed view', () => {
    const l = buildConsolidatedLedger({
      scope: 'company', transactions: rows,
      openingBalance: 8000, from: '2035-01-15', to: '2035-01-31',
    });
    expect(l.lines).toHaveLength(1);          // only 'd'
    expect(l.openingBalance).toBe(8000);
    expect(l.closingBalance).toBe(12000);
  });

  it('a settlement reduces what the business owes the owner', () => {
    const withPayout = [...rows, t('s', 'settlement', -12000, '2035-01-25')];
    const l = buildConsolidatedLedger({ scope: 'owner', scopeId: 'own1', transactions: withPayout });
    expect(l.closingBalance).toBe(0);
    expect(l.summary.totalSettlements).toBe(12000); // positive magnitude
  });

  it('sorts chronologically and breaks ties by id for determinism', () => {
    const shuffled = [
      t('z', 'revenue', 1, '2035-02-01'),
      t('a', 'revenue', 1, '2035-02-01'),
      t('m', 'revenue', 1, '2035-01-01'),
    ];
    const l = buildConsolidatedLedger({ scope: 'company', transactions: shuffled });
    expect(l.lines.map((x) => x.id)).toEqual(['m', 'a', 'z']);
  });

  it('handles an empty ledger without NaN', () => {
    const l = buildConsolidatedLedger({ scope: 'company', transactions: [] });
    expect(l.closingBalance).toBe(0);
    expect(l.summary.entryCount).toBe(0);
  });

  it('excludes rows outside the date window from the totals', () => {
    const l = buildConsolidatedLedger({
      scope: 'company', transactions: rows, from: '2035-01-10', to: '2035-01-31',
    });
    // only 'd' (revenue 4000) is in window
    expect(l.summary.totalRevenue).toBe(4000);
    expect(l.summary.totalCommissions).toBe(0);
  });
});

describe('administrative fee — additive only, does not touch the P&L view', () => {
  const rows = [
    t('a', 'revenue', 10000, '2035-01-05'),
    t('b', 'commission', 1500, '2035-01-06'),
    t('c', 'expense', 500, '2035-01-07'),
    t('d', 'revenue', 4000, '2035-01-20'),
  ];

  it('signedDelta and closingBalance are byte-identical whether or not adminFee is set', () => {
    const withFees = rows.map((r, i) => ({ ...r, adminFee: (i + 1) * 100, adminFeeRate: 4 }));
    const withoutFees = buildConsolidatedLedger({ scope: 'company', transactions: rows });
    const withFeesLedger = buildConsolidatedLedger({ scope: 'company', transactions: withFees });
    expect(withFeesLedger.closingBalance).toBe(withoutFees.closingBalance);
    expect(withFeesLedger.lines.map((l) => l.delta)).toEqual(withoutFees.lines.map((l) => l.delta));
    expect(withFeesLedger.lines.map((l) => l.balance)).toEqual(withoutFees.lines.map((l) => l.balance));
  });

  it('sums adminFee into the new totalAdminFees field without affecting netBalance', () => {
    const withFees = rows.map((r) => ({ ...r, adminFee: 50 }));
    const l = buildConsolidatedLedger({ scope: 'company', transactions: withFees });
    expect(l.summary.totalAdminFees).toBe(200); // 4 rows * 50
    expect(l.summary.netBalance).toBe(12000); // unchanged from the fee-free case
  });
});
