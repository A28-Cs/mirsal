// VIORA — Current Accounts (الحسابات الجارية): party balances vs. the ADMIN HUB.
//
// PARTY BALANCE SIGN MODEL — from the ADMIN HUB's point of view (whole SAR)
//
//   net > 0  -> «له»   the admin OWES this party        (a liability)
//   net < 0  -> «عليه» this party OWES the admin        (a receivable)
//   net = 0  -> settled
//
// This is NOT signedDelta(). signedDelta() is a P&L view (revenue +, expense −).
// A party balance is a BALANCE-SHEET view: which way money moved, and for whom.
// Using signedDelta here would silently invert half the parties — e.g. a
// `commission` row is −|amount| to the P&L AND to the owner's balance only by
// coincidence (see directionForType), while a `revenue` row is +|amount| to
// the P&L but must ALSO be +|amount| to the OWNER (we now hold their cash),
// never to the guest who paid it (see counterparty.ts, D5).
//
// The rule is DIRECTION-driven, never type-driven:
//   inbound  -> +|amount|   (the admin now holds the party's money -> admin owes)
//   outbound -> -|amount|   (the admin paid the party out)
// ±Math.abs mirror signedDelta's defensiveness: a stray stored sign can never
// flip a payout into a receipt.
//
// THE ADMIN FEE CONTRIBUTES ZERO TO A PARTY BALANCE (deliberate, tested):
//   on_top   — the fee is billed to the PAYER on top of `amount`; the
//              counterparty's account is untouched (the owner's net payable
//              is unchanged; the fee is company income).
//   deducted — the fee is already INSIDE `amount`; the party's dues are
//              discharged in full and they simply receive less cash. Applying
//              it again would double-count.
// `PartyAccount.adminFees` therefore REPORTS the fees on a party's rows and is
// explicitly excluded from `net`. Because a corrective_entry mirrors (negates)
// the original row's fee, a fully-corrected pair nets `adminFees` to exactly 0.
//
// Current accounts are COMPUTED, no `Party` table (see plan D7): party
// identity already lives in User/Company/Booking, and a cache table would
// duplicate three sources of truth and risk drifting from the transactions
// it's meant to summarise — the exact failure class finance-audit.test.ts
// hunts. `signedDelta`/`buildConsolidatedLedger` (the P&L ledger) are left
// untouched; this module folds the SAME rows through a different, balance-
// sheet-oriented lens.

import { prisma } from '@/lib/prisma';
import { mapTransaction } from '@/lib/data/mappers';
import {
  buildConsolidatedLedger,
  computeOpeningBalance,
  getOwnerLedger,
  type ConsolidatedLedger,
  type LedgerQuery,
} from '@/lib/finance/consolidated-ledger';
import { directionForType } from '@/lib/finance/counterparty';
import { UNASSIGNED_PARTY_ID, unassignedParty, type CounterpartyRef } from '@/lib/finance/counterparty';
import type { Prisma } from '@prisma/client';
import type { Transaction, PartyType, PartyAccount, PartyAccountsResult } from '@/types';

/** PURE. The signed contribution of one transaction to ITS COUNTERPARTY's balance. */
export function partyDelta(
  t: Pick<Transaction, 'type' | 'amount' | 'direction' | 'ownerId'>,
): number {
  const direction = t.direction ?? directionForType(t.type, t.amount);
  return direction === 'inbound' ? Math.abs(t.amount) : -Math.abs(t.amount);
}

/**
 * Legacy fallback (pre-migration rows with no counterpartyType): `ownerId` set
 * -> the owner party (matches directionForType's booking-linked assumption);
 * otherwise -> unassignedParty() (غير محدد). No SQL backfill by design — see
 * the migration comment and plan D8. PURE.
 */
export function resolveLegacyParty(
  t: Pick<Transaction, 'ownerId' | 'counterpartyName'>,
): CounterpartyRef {
  if (t.ownerId) {
    return { type: 'owner', id: t.ownerId, name: t.counterpartyName ?? 'مالك' };
  }
  return unassignedParty();
}

function resolvePartyRef(t: Transaction): CounterpartyRef {
  if (t.counterpartyType && t.counterpartyId) {
    return { type: t.counterpartyType, id: t.counterpartyId, name: t.counterpartyName ?? t.counterpartyId };
  }
  return resolveLegacyParty(t);
}

function inWindow(dateStr: string, from?: string, to?: string): boolean {
  const d = dateStr.slice(0, 10);
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

export interface BuildPartyAccountsInput {
  transactions: Transaction[];
  from?: string;
  to?: string;
  generatedAt?: string;
}

/**
 * PURE: fold transactions into one PartyAccount per counterparty. Deterministic
 * ordering — sorted by `net` descending, tie-broken by `partyId` — so the same
 * input always renders in the same row order regardless of fetch order.
 */
export function buildPartyAccounts(input: BuildPartyAccountsInput): PartyAccountsResult {
  const { transactions, from, to, generatedAt = new Date().toISOString() } = input;

  const map = new Map<string, PartyAccount>();

  for (const t of transactions) {
    if (!inWindow(t.date, from, to)) continue;

    const party = resolvePartyRef(t);
    const key = `${party.type}:${party.id}`;
    const cur: PartyAccount =
      map.get(key) ?? {
        partyType: party.type,
        partyId: party.id,
        partyName: party.name,
        credit: 0,
        debit: 0,
        adminFees: 0,
        net: 0,
        entryCount: 0,
        lastActivity: undefined,
      };

    // Prefer an explicit, row-level counterpartyName over a generic legacy
    // placeholder ('مالك' / 'غير محدد' from resolveLegacyParty), regardless of
    // processing order — otherwise an early legacy row's placeholder would
    // permanently stick even once a properly-attributed row for the same
    // party arrives (transactions are folded oldest-first).
    if (t.counterpartyName && cur.partyName !== t.counterpartyName) {
      cur.partyName = t.counterpartyName;
    }

    const delta = partyDelta(t);
    if (delta >= 0) cur.credit += delta;
    else cur.debit += Math.abs(delta);
    // Signed sum — a corrective_entry's mirrored (negative) fee nets a fully
    // reversed row's fee contribution back to exactly 0.
    cur.adminFees += t.adminFee ?? 0;
    cur.entryCount += 1;
    if (!cur.lastActivity || t.date > cur.lastActivity) cur.lastActivity = t.date;
    cur.net = cur.credit - cur.debit;

    map.set(key, cur);
  }

  const parties = [...map.values()].sort((a, b) => {
    if (b.net !== a.net) return b.net - a.net;
    return a.partyId.localeCompare(b.partyId);
  });

  const totals = {
    totalCredit: parties.reduce((s, p) => s + p.credit, 0),
    totalDebit: parties.reduce((s, p) => s + p.debit, 0),
    net: parties.reduce((s, p) => s + p.net, 0),
    totalAdminFees: parties.reduce((s, p) => s + p.adminFees, 0),
    partyCount: parties.length,
    entryCount: parties.reduce((s, p) => s + p.entryCount, 0),
  };

  return { parties, totals, from, to, generatedAt };
}

// ---------------------------------------------------------------------------
// DB-backed wrappers.
// ---------------------------------------------------------------------------

export interface PartyAccountsQuery {
  companyId?: string | null;
  from?: string;
  to?: string;
  partyType?: PartyType;
}

/** Company-wide (or tenant-scoped) current-accounts view across every party. */
export async function getPartyAccounts(query: PartyAccountsQuery = {}): Promise<PartyAccountsResult> {
  const where: Prisma.TransactionWhereInput = {};
  if (query.companyId !== undefined) where.companyId = query.companyId;
  if (query.from || query.to) {
    where.date = {
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
    };
  }

  const rows = await prisma.transaction.findMany({ where, orderBy: { date: 'asc' } });
  const result = buildPartyAccounts({
    transactions: rows.map(mapTransaction),
    from: query.from,
    to: query.to,
  });

  if (!query.partyType) return result;

  // Re-derive totals from the filtered subset — the global totals above
  // include every party type and would misrepresent a single-type view.
  const parties = result.parties.filter((p) => p.partyType === query.partyType);
  return {
    ...result,
    parties,
    totals: {
      totalCredit: parties.reduce((s, p) => s + p.credit, 0),
      totalDebit: parties.reduce((s, p) => s + p.debit, 0),
      net: parties.reduce((s, p) => s + p.net, 0),
      totalAdminFees: parties.reduce((s, p) => s + p.adminFees, 0),
      partyCount: parties.length,
      entryCount: parties.reduce((s, p) => s + p.entryCount, 0),
    },
  };
}

/**
 * Drill-down: one party's chronological ledger with a running balance, reusing
 * `buildConsolidatedLedger` (the P&L fold). For `owner` this delegates to the
 * existing, tested `getOwnerLedger` — matched on `ownerId` alone, which already
 * covers legacy rows with no `counterpartyType` (resolveLegacyParty's fallback).
 */
export async function getPartyLedger(
  partyType: PartyType,
  partyId: string,
  query: LedgerQuery = {},
): Promise<ConsolidatedLedger> {
  if (partyType === 'owner') {
    return getOwnerLedger(partyId, query);
  }

  const where: Prisma.TransactionWhereInput =
    partyId === UNASSIGNED_PARTY_ID
      ? { OR: [{ counterpartyType: 'unassigned' }, { counterpartyType: null, ownerId: null }] }
      : { counterpartyType: partyType, counterpartyId: partyId };
  if (query.companyId !== undefined) where.companyId = query.companyId;

  const dateFilter: Prisma.TransactionWhereInput =
    query.from || query.to
      ? {
          date: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
          },
        }
      : {};

  const [rows, opening] = await Promise.all([
    prisma.transaction.findMany({ where: { ...where, ...dateFilter }, orderBy: { date: 'asc' } }),
    computeOpeningBalance(where, query.from),
  ]);

  return buildConsolidatedLedger({
    // Reusing the 'owner' scope label — this is a general PARTY ledger, not
    // specifically an owner's; ConsolidatedLedger.scope has no 'party' variant
    // (kept untouched deliberately, see file header).
    scope: 'owner',
    scopeId: partyId,
    companyId: query.companyId ?? null,
    transactions: rows.map(mapTransaction),
    openingBalance: opening,
    from: query.from,
    to: query.to,
  });
}
