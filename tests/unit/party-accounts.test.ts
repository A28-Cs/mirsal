// VIORA — Current Accounts (الحسابات الجارية) balance engine.
//
// Adversarial in the same spirit as finance-audit.test.ts: a party balance is
// a claim about who owes whom, so a sign flip or a double-counted fee is a
// real-money bug, not a style nit.

import { describe, it, expect } from 'vitest';
import { buildPartyAccounts, partyDelta, resolveLegacyParty } from '@/lib/finance/party-accounts';
import { UNASSIGNED_PARTY_ID } from '@/lib/finance/counterparty';
import type { Transaction, TransactionType } from '@/types';

const t = (
  id: string,
  type: TransactionType,
  amount: number,
  extra: Partial<Transaction> = {},
): Transaction => ({
  id,
  type,
  amount,
  date: '2035-01-01',
  description: 'x',
  category: 'c',
  createdAt: '2035-01-01',
  ...extra,
});

describe('partyDelta — sign robustness', () => {
  it('a stray sign on the stored amount never flips outbound into a credit', () => {
    expect(partyDelta({ type: 'settlement', amount: 8100, direction: 'outbound', ownerId: 'o1' })).toBe(-8100);
    expect(partyDelta({ type: 'settlement', amount: -8100, direction: 'outbound', ownerId: 'o1' })).toBe(-8100);
  });

  it('inbound is always positive regardless of stored sign', () => {
    expect(partyDelta({ type: 'revenue', amount: 500, direction: 'inbound', ownerId: 'o1' })).toBe(500);
    expect(partyDelta({ type: 'revenue', amount: -500, direction: 'inbound', ownerId: 'o1' })).toBe(500);
  });

  it('falls back to directionForType when direction is missing (legacy rows)', () => {
    // 'expense' has no explicit direction -> falls back to 'outbound'.
    expect(partyDelta({ type: 'expense', amount: 300, direction: undefined, ownerId: 'o1' })).toBe(-300);
    // 'revenue' falls back to 'inbound'.
    expect(partyDelta({ type: 'revenue', amount: 300, direction: undefined, ownerId: 'o1' })).toBe(300);
  });
});

describe('resolveLegacyParty', () => {
  it('resolves to the owner when ownerId is set', () => {
    const p = resolveLegacyParty({ ownerId: 'own2', counterpartyName: undefined });
    expect(p).toEqual({ type: 'owner', id: 'own2', name: 'مالك' });
  });

  it('falls back to unassigned when there is no owner to attribute to', () => {
    const p = resolveLegacyParty({ ownerId: undefined, counterpartyName: undefined });
    expect(p.type).toBe('unassigned');
    expect(p.id).toBe(UNASSIGNED_PARTY_ID);
  });
});

describe('buildPartyAccounts — a closed booking cycle', () => {
  // revenue 10,000 (fee 400, on_top -> doesn't touch the party) then
  // commission 1,500 (exempt, fee 0) then a settlement that fully discharges
  // the remaining 8,500 owed (fee 340, deducted -> also doesn't touch the
  // party) -- the owner's account should net to exactly zero.
  const rows = [
    t('rev', 'revenue', 10000, {
      direction: 'inbound', ownerId: 'own1',
      counterpartyType: 'owner', counterpartyId: 'own1', counterpartyName: 'مالك تجريبي',
      adminFee: 400, adminFeeRate: 4, adminFeeMode: 'on_top',
    }),
    t('com', 'commission', 1500, {
      direction: 'outbound', ownerId: 'own1',
      counterpartyType: 'owner', counterpartyId: 'own1', counterpartyName: 'مالك تجريبي',
      adminFee: 0,
    }),
    t('set', 'settlement', -8500, {
      direction: 'outbound', ownerId: 'own1',
      counterpartyType: 'owner', counterpartyId: 'own1', counterpartyName: 'مالك تجريبي',
      adminFee: 340, adminFeeRate: 4, adminFeeMode: 'deducted',
    }),
  ];

  it('nets the owner to exactly zero', () => {
    const result = buildPartyAccounts({ transactions: rows });
    const owner = result.parties.find((p) => p.partyId === 'own1')!;
    expect(owner.credit).toBe(10000);
    expect(owner.debit).toBe(10000);
    expect(owner.net).toBe(0);
  });

  it('sums the administrative fees charged across the cycle (reported, not netted)', () => {
    const result = buildPartyAccounts({ transactions: rows });
    const owner = result.parties.find((p) => p.partyId === 'own1')!;
    expect(owner.adminFees).toBe(740); // 400 + 0 + 340
    expect(result.totals.totalAdminFees).toBe(740);
  });

  it('the fee never moves a party balance — zeroing every adminFee changes nothing', () => {
    const withFees = buildPartyAccounts({ transactions: rows });
    const zeroed = rows.map((r) => ({ ...r, adminFee: 0 }));
    const withoutFees = buildPartyAccounts({ transactions: zeroed });
    expect(withoutFees.parties.map((p) => ({ id: p.partyId, net: p.net, credit: p.credit, debit: p.debit }))).toEqual(
      withFees.parties.map((p) => ({ id: p.partyId, net: p.net, credit: p.credit, debit: p.debit })),
    );
  });

  it('conserves money across the closed cycle — the deltas sum to zero', () => {
    const total = rows.reduce((s, r) => s + partyDelta(r), 0);
    expect(total).toBe(0);
    const result = buildPartyAccounts({ transactions: rows });
    expect(result.totals.net).toBe(0);
    expect(result.totals.net).toBe(result.parties.reduce((s, p) => s + p.net, 0));
  });
});

describe('buildPartyAccounts — corrective entry nets the fee to exactly zero', () => {
  const rows = [
    t('rev', 'revenue', 10000, {
      direction: 'inbound', ownerId: 'own1',
      counterpartyType: 'owner', counterpartyId: 'own1', counterpartyName: 'مالك',
      adminFee: 400,
    }),
    t('rev-corr', 'corrective_entry', -10000, {
      direction: 'outbound', ownerId: 'own1', reversesId: 'rev',
      counterpartyType: 'owner', counterpartyId: 'own1', counterpartyName: 'مالك',
      adminFee: -400,
    }),
  ];

  it('a fully-corrected pair nets both the balance and the reported fee to zero', () => {
    const result = buildPartyAccounts({ transactions: rows });
    const owner = result.parties.find((p) => p.partyId === 'own1')!;
    expect(owner.net).toBe(0);
    expect(owner.adminFees).toBe(0);
  });
});

describe('buildPartyAccounts — name resolution across mixed legacy/attributed rows', () => {
  it('an authoritative counterpartyName overrides an earlier generic legacy placeholder', () => {
    // Two rows for the SAME owner: an older legacy row (no counterpartyName,
    // resolves to the generic 'مالك' placeholder) folded first, then a newer,
    // properly-attributed row for the same ownerId. Even though the legacy
    // row is processed first (oldest-first), the real name must win.
    const legacy = t('legacy', 'expense', 100, { date: '2035-01-01', ownerId: 'own9' });
    const attributed = t('att', 'revenue', 500, {
      date: '2035-02-01', direction: 'inbound', ownerId: 'own9',
      counterpartyType: 'owner', counterpartyId: 'own9', counterpartyName: 'نواف السبيعي',
    });
    const result = buildPartyAccounts({ transactions: [legacy, attributed] });
    expect(result.parties).toHaveLength(1);
    expect(result.parties[0].partyName).toBe('نواف السبيعي');
    expect(result.parties[0].entryCount).toBe(2);
  });
});

describe('buildPartyAccounts — legacy rows are not dropped', () => {
  it('a pre-migration row with an ownerId but no counterpartyType lands under that owner', () => {
    const legacyRow = t('legacy1', 'expense', 300, { ownerId: 'own2' });
    const result = buildPartyAccounts({ transactions: [legacyRow] });
    expect(result.parties).toHaveLength(1);
    expect(result.parties[0].partyType).toBe('owner');
    expect(result.parties[0].partyId).toBe('own2');
    expect(result.parties[0].debit).toBe(300); // 'expense' falls back to outbound
    expect(result.parties[0].adminFees).toBe(0);
  });

  it('a pre-migration row with no owner at all lands under "unassigned" (غير محدد)', () => {
    const legacyRow = t('legacy2', 'adjustment', 200);
    const result = buildPartyAccounts({ transactions: [legacyRow] });
    expect(result.parties).toHaveLength(1);
    expect(result.parties[0].partyType).toBe('unassigned');
    expect(result.parties[0].partyId).toBe(UNASSIGNED_PARTY_ID);
  });
});

describe('buildPartyAccounts — deterministic ordering', () => {
  it('sorts by net descending with a partyId tie-break, regardless of input order', () => {
    const rows = [
      t('a', 'revenue', 500, { direction: 'inbound', ownerId: 'zeta', counterpartyType: 'owner', counterpartyId: 'zeta', counterpartyName: 'Z' }),
      t('b', 'revenue', 500, { direction: 'inbound', ownerId: 'alpha', counterpartyType: 'owner', counterpartyId: 'alpha', counterpartyName: 'A' }),
      t('c', 'revenue', 100, { direction: 'inbound', ownerId: 'beta', counterpartyType: 'owner', counterpartyId: 'beta', counterpartyName: 'B' }),
    ];
    const forward = buildPartyAccounts({ transactions: rows });
    const reversed = buildPartyAccounts({ transactions: [...rows].reverse() });
    // 'alpha' and 'zeta' tie at net=500 -> tie-broken by partyId ('alpha' < 'zeta').
    expect(forward.parties.map((p) => p.partyId)).toEqual(['alpha', 'zeta', 'beta']);
    expect(reversed.parties.map((p) => p.partyId)).toEqual(forward.parties.map((p) => p.partyId));
  });
});

describe('buildPartyAccounts — date windowing', () => {
  it('excludes rows outside the [from, to] window', () => {
    const rows = [
      t('in', 'revenue', 1000, { direction: 'inbound', ownerId: 'o1', date: '2035-06-15', counterpartyType: 'owner', counterpartyId: 'o1', counterpartyName: 'O' }),
      t('out', 'revenue', 5000, { direction: 'inbound', ownerId: 'o1', date: '2035-01-01', counterpartyType: 'owner', counterpartyId: 'o1', counterpartyName: 'O' }),
    ];
    const result = buildPartyAccounts({ transactions: rows, from: '2035-06-01', to: '2035-06-30' });
    expect(result.parties).toHaveLength(1);
    expect(result.parties[0].credit).toBe(1000);
  });
});
