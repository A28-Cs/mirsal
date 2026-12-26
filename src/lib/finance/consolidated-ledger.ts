// VIORA — Consolidated Ledger / Statement of Account (دفتر حسابات موحد)
//
// A single cumulative view that answers "what is our running balance?" —
// company-wide and per owner — instead of reading dues one booking at a time.
//
// It folds EVERY ledger transaction (revenue, expense, commission, adjustment,
// corrective_entry, settlement, transfer) into one chronological statement with
// a running balance, plus a rolled-up summary (totals by type + net balance +
// outstanding dues).
//
// Sign / balance model (whole SAR):
//   Each transaction contributes a SIGNED delta to the running balance:
//     revenue          → +amount      (money earned)
//     settlement/…out  → −|amount|    (money paid out; stored negative already)
//     expense/commission → −|amount|  (costs; stored as positive magnitude, so
//                                       we subtract them here)
//     adjustment/corrective_entry → +amount (already signed by the caller)
//     transfer         → +amount      (already signed; internal, usually netted)
//
// We normalise from the raw `amount` (which historically is a positive
// magnitude for expense/commission) into a signed `delta` via `signedDelta`,
// so the running balance is meaningful regardless of how a row was stored.
//
// The core (`buildConsolidatedLedger`) is PURE and unit-testable; the DB
// wrappers (`getCompanyLedger`, `getOwnerLedger`) just fetch + delegate.

import { prisma } from '@/lib/prisma';
import { mapTransaction } from '@/lib/data/mappers';
import type { Prisma } from '@prisma/client';
import type { Transaction, TransactionType } from '@/types';

/** One line of the statement, with the running balance AFTER this entry. */
export interface LedgerLine {
  id: string;
  date: string;
  type: TransactionType;
  description: string;
  category: string;
  /** Raw stored amount (magnitude for expense/commission, signed otherwise). */
  amount: number;
  /** Normalised signed contribution to the running balance. */
  delta: number;
  /** Running balance AFTER applying this line's delta. */
  balance: number;
  ownerId?: string;
  propertyId?: string;
  bookingId?: string;
  notes?: string;
  reversesId?: string;
}

export interface LedgerSummary {
  totalRevenue: number;
  totalExpenses: number;
  totalCommissions: number;
  totalAdjustments: number; // net of adjustment + corrective_entry (signed)
  totalSettlements: number; // total paid out (positive magnitude)
  totalTransfers: number; // net signed transfer deltas
  /** Administrative fees charged across all rows in the window (signed sum —
   *  a corrective_entry's mirrored fee nets a reversed row back to zero). Does
   *  NOT affect netBalance (see lib/finance/admin-fee.ts + party-accounts.ts). */
  totalAdminFees: number;
  /** Cumulative net balance = opening + Σ deltas. */
  netBalance: number;
  /** Balance carried in before the first line in the window. */
  openingBalance: number;
  entryCount: number;
}

export interface ConsolidatedLedger {
  scope: 'company' | 'owner';
  scopeId?: string; // ownerId when scope === 'owner'
  companyId?: string | null;
  from?: string;
  to?: string;
  generatedAt: string;
  openingBalance: number;
  closingBalance: number;
  summary: LedgerSummary;
  lines: LedgerLine[];
}

/**
 * Normalise a transaction into its SIGNED contribution to the running balance.
 * Handles the historical convention where expense/commission are stored as a
 * positive magnitude (we subtract them), while settlement/adjustment/corrective
 * are already signed by the writer.
 */
export function signedDelta(t: Pick<Transaction, 'type' | 'amount'>): number {
  switch (t.type) {
    case 'revenue':
      return Math.abs(t.amount);
    case 'expense':
    case 'commission':
      // Stored as a positive magnitude historically → subtract. If a negative
      // was ever stored, respect it by using -|amount| consistently.
      return -Math.abs(t.amount);
    case 'settlement':
    case 'adjustment':
    case 'corrective_entry':
    case 'transfer':
      // Already signed by the caller (settlement is stored negative).
      return t.amount;
    default:
      return t.amount;
  }
}

export interface BuildLedgerInput {
  scope: 'company' | 'owner';
  scopeId?: string;
  companyId?: string | null;
  transactions: Transaction[];
  /** Balance carried in before the window (default 0). */
  openingBalance?: number;
  from?: string;
  to?: string;
  generatedAt?: string;
}

/** PURE: fold sorted transactions into a running-balance statement + summary. */
export function buildConsolidatedLedger(
  input: BuildLedgerInput,
): ConsolidatedLedger {
  const {
    scope,
    scopeId,
    companyId,
    transactions,
    openingBalance = 0,
    from,
    to,
    generatedAt = new Date().toISOString(),
  } = input;

  const inWindow = (d: string) => {
    const day = d.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  };

  // Chronological, tie-broken by id for determinism.
  const sorted = [...transactions]
    .filter((t) => inWindow(t.date))
    .sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      return d !== 0 ? d : a.id.localeCompare(b.id);
    });

  const summary: LedgerSummary = {
    totalRevenue: 0,
    totalExpenses: 0,
    totalCommissions: 0,
    totalAdjustments: 0,
    totalSettlements: 0,
    totalTransfers: 0,
    totalAdminFees: 0,
    netBalance: openingBalance,
    openingBalance,
    entryCount: sorted.length,
  };

  let balance = openingBalance;
  const lines: LedgerLine[] = sorted.map((t) => {
    const delta = signedDelta(t);
    balance += delta;
    summary.totalAdminFees += t.adminFee ?? 0;

    switch (t.type) {
      case 'revenue':
        summary.totalRevenue += Math.abs(t.amount);
        break;
      case 'expense':
        summary.totalExpenses += Math.abs(t.amount);
        break;
      case 'commission':
        summary.totalCommissions += Math.abs(t.amount);
        break;
      case 'adjustment':
      case 'corrective_entry':
        summary.totalAdjustments += t.amount;
        break;
      case 'settlement':
        summary.totalSettlements += Math.abs(t.amount);
        break;
      case 'transfer':
        summary.totalTransfers += t.amount;
        break;
    }

    return {
      id: t.id,
      date: t.date,
      type: t.type,
      description: t.description,
      category: t.category,
      amount: t.amount,
      delta,
      balance,
      ownerId: t.ownerId,
      propertyId: t.propertyId,
      bookingId: t.bookingId,
      notes: t.notes,
      reversesId: t.reversesId,
    };
  });

  summary.netBalance = balance;

  return {
    scope,
    scopeId,
    companyId,
    from,
    to,
    generatedAt,
    openingBalance,
    closingBalance: balance,
    summary,
    lines,
  };
}

// ---------------------------------------------------------------------------
// DB-backed wrappers.
// ---------------------------------------------------------------------------

/** Sum the signed deltas of all transactions STRICTLY before `from`. Exported
 *  for reuse by party-accounts.ts's non-owner party ledger drill-down. */
export async function computeOpeningBalance(
  where: Prisma.TransactionWhereInput,
  from?: string,
): Promise<number> {
  if (!from) return 0;
  const priorRows = await prisma.transaction.findMany({
    where: { ...where, date: { lt: new Date(from) } },
    select: { type: true, amount: true },
  });
  return priorRows.reduce((acc, r) => acc + signedDelta(r as Pick<Transaction, 'type' | 'amount'>), 0);
}

export interface LedgerQuery {
  companyId?: string | null;
  from?: string;
  to?: string;
}

/**
 * Company-wide consolidated ledger. Aggregates EVERY transaction in scope into
 * one running-balance statement of account.
 */
export async function getCompanyLedger(
  query: LedgerQuery = {},
): Promise<ConsolidatedLedger> {
  const where: Prisma.TransactionWhereInput = {};
  if (query.companyId !== undefined) where.companyId = query.companyId;

  const [rows, opening] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        ...where,
        ...(query.from || query.to
          ? {
              date: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: { date: 'asc' },
    }),
    computeOpeningBalance(where, query.from),
  ]);

  return buildConsolidatedLedger({
    scope: 'company',
    companyId: query.companyId ?? null,
    transactions: rows.map(mapTransaction),
    openingBalance: opening,
    from: query.from,
    to: query.to,
  });
}

/**
 * Per-owner consolidated ledger — the owner's Statement of Account. Includes
 * every transaction attributed to the owner (revenue/commission/expense on
 * their properties, adjustments, and settlement payouts), with a running
 * balance representing what the business still owes the owner.
 */
export async function getOwnerLedger(
  ownerId: string,
  query: LedgerQuery = {},
): Promise<ConsolidatedLedger> {
  if (!ownerId) throw new Error('ownerId is required');

  const where: Prisma.TransactionWhereInput = { ownerId };
  if (query.companyId !== undefined) where.companyId = query.companyId;

  const [rows, opening] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        ...where,
        ...(query.from || query.to
          ? {
              date: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: { date: 'asc' },
    }),
    computeOpeningBalance(where, query.from),
  ]);

  return buildConsolidatedLedger({
    scope: 'owner',
    scopeId: ownerId,
    companyId: query.companyId ?? null,
    transactions: rows.map(mapTransaction),
    openingBalance: opening,
    from: query.from,
    to: query.to,
  });
}

/**
 * Company statement PLUS a per-owner breakdown in one call — the "cumulative
 * view for the company as a whole, and individually for each property owner".
 */
export async function getConsolidatedStatement(
  query: LedgerQuery = {},
): Promise<{
  company: ConsolidatedLedger;
  owners: ConsolidatedLedger[];
}> {
  const company = await getCompanyLedger(query);

  // Distinct owners that appear in the company ledger window.
  const ownerIds = [
    ...new Set(company.lines.map((l) => l.ownerId).filter((x): x is string => !!x)),
  ];

  const owners = await Promise.all(
    ownerIds.map((ownerId) => getOwnerLedger(ownerId, query)),
  );

  return { company, owners };
}
