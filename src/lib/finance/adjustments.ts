// VIORA — Adjustments & Corrective Entries service (إدارة التسويات والتعديلات)
//
// Records ledger entries that are NOT tied to a booking:
//
//   • adjustment       — a manual balance correction (+ credit / − debit),
//                         e.g. a goodwill credit, a rounding fix, a manual
//                         write-off. Not linked to any prior entry.
//   • corrective_entry — a reversal / reclassification of a SPECIFIC prior
//                         transaction. It links back via `reversesId` and, by
//                         convention, carries the opposite sign of the entry it
//                         corrects, so the two net to zero.
//
// Sign convention (whole SAR):
//   positive amount = credit-like (increases balance owed TO the counterparty)
//   negative amount = debit-like  (decreases it)
// The caller passes a SIGNED amount; we validate it is a non-zero integer.
//
// Everything is written inside prisma.$transaction where more than one row is
// touched (corrective entries validate + insert atomically), preserving
// financial integrity.

import { prisma } from '@/lib/prisma';
import { mapTransaction } from '@/lib/data/mappers';
import {
  applyAdminFee,
  resolveAdminFeeRate,
  invertDirection,
  mirrorAdminFee,
  type AppliedAdminFee,
} from '@/lib/finance/admin-fee';
import { deriveCounterparty, directionForType } from '@/lib/finance/counterparty';
import type { Transaction, PartyType, TxDirection } from '@/types';

/** Common optional scoping/linking fields for a corrective ledger entry. */
export interface LedgerScope {
  /** Tenant company (recommended for non-property entries). */
  companyId?: string | null;
  /** Optional links — an adjustment MAY target a property/owner/unit/booking. */
  propertyId?: string | null;
  ownerId?: string | null;
  unitId?: string | null;
  bookingId?: string | null;
}

export interface RecordAdjustmentInput extends LedgerScope {
  /** SIGNED whole-SAR amount (non-zero). Positive = credit, negative = debit. */
  amount: number;
  description: string;
  /** Category label (e.g. 'goodwill', 'write_off', 'rounding'). Default 'adjustment'. */
  category?: string;
  /** Audit note. */
  notes?: string;
  /** Effective date (defaults to now). */
  date?: Date;
  /**
   * Charge the administrative fee on this adjustment. Default true (the
   * requirement is "all types"), but a pure book correction — a rounding fix,
   * a goodwill credit — arguably shouldn't carry one, so the caller/UI may
   * opt out explicitly (see AdjustmentModal's checkbox).
   */
  chargeAdminFee?: boolean;
  /** Optional explicit counterparty; falls back to ownerId/propertyId/bookingId, then "unassigned". */
  counterpartyType?: PartyType;
  counterpartyId?: string;
  counterpartyName?: string;
}

/** Guard: amount must be a finite, non-zero integer (whole SAR). */
function assertSignedAmount(amount: number): void {
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount === 0) {
    throw new Error('amount must be a non-zero integer (whole SAR)');
  }
}

/**
 * Record a standalone ADJUSTMENT (not tied to a booking). Single insert; wrapped
 * in a transaction for a consistent API and future-proofing (e.g. if we later
 * also touch a running-balance cache).
 */
export async function recordAdjustment(
  input: RecordAdjustmentInput,
): Promise<Transaction> {
  assertSignedAmount(input.amount);
  if (!input.description?.trim()) {
    throw new Error('description is required');
  }

  const direction: TxDirection = directionForType('adjustment', input.amount);
  const chargeFee = input.chargeAdminFee ?? true;
  let applied: AppliedAdminFee;
  if (chargeFee) {
    const rate = await resolveAdminFeeRate(input.companyId ?? null);
    applied = applyAdminFee({ base: input.amount, rate, type: 'adjustment', direction });
  } else {
    const magnitude = Math.abs(input.amount);
    applied = { fee: 0, rate: null, mode: null, payerTotal: magnitude, netToParty: magnitude };
  }
  const counterparty = await deriveCounterparty({
    type: 'adjustment',
    explicit:
      input.counterpartyType && input.counterpartyId
        ? { type: input.counterpartyType, id: input.counterpartyId, name: input.counterpartyName }
        : null,
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    bookingId: input.bookingId,
    amount: input.amount,
  });

  const row = await prisma.$transaction(async (tx) => {
    return tx.transaction.create({
      data: {
        type: 'adjustment',
        amount: input.amount,
        description: input.description.trim(),
        category: input.category?.trim() || 'adjustment',
        date: input.date ?? new Date(),
        notes: input.notes ?? null,
        companyId: input.companyId ?? null,
        propertyId: input.propertyId ?? null,
        ownerId: input.ownerId ?? null,
        unitId: input.unitId ?? null,
        bookingId: input.bookingId ?? null,
        adminFee: applied.fee,
        adminFeeRate: applied.rate,
        adminFeeMode: applied.mode,
        direction,
        counterpartyType: counterparty.type,
        counterpartyId: counterparty.id,
        counterpartyName: counterparty.name,
      },
    });
  });

  console.log(
    `[LEDGER][ADJUSTMENT] id=${row.id} amount=${row.amount} ` +
      `category=${row.category} company=${row.companyId ?? '-'} ` +
      `owner=${row.ownerId ?? '-'} property=${row.propertyId ?? '-'}`,
  );
  return mapTransaction(row);
}

export interface RecordCorrectiveEntryInput {
  /** Id of the prior transaction being corrected/reversed. */
  reversesId: string;
  /**
   * SIGNED amount for the correction. Omit to auto-reverse the FULL original
   * amount (i.e. post -original.amount). Provide an explicit signed amount for
   * a partial correction / reclassification.
   */
  amount?: number;
  /** Reason for the correction (required — this is an audit-heavy entry). */
  description: string;
  category?: string;
  notes?: string;
  date?: Date;
}

/**
 * Record a CORRECTIVE ENTRY against a specific prior transaction. Atomically:
 *   1. loads and validates the original exists,
 *   2. rejects correcting an entry that was already corrected (idempotency
 *      guard — prevents accidental double reversals),
 *   3. inserts the corrective row (default = full reverse) inheriting the
 *      original's scope (company/owner/property) so the statement nets out.
 */
export async function recordCorrectiveEntry(
  input: RecordCorrectiveEntryInput,
): Promise<{ correction: Transaction; original: Transaction }> {
  if (!input.description?.trim()) {
    throw new Error('description (reason) is required for a corrective entry');
  }

  const result = await prisma.$transaction(async (tx) => {
    const original = await tx.transaction.findUnique({
      where: { id: input.reversesId },
    });
    if (!original) {
      throw new Error(`original transaction not found: ${input.reversesId}`);
    }

    // Guard against double-correcting the same entry.
    const already = await tx.transaction.findFirst({
      where: { reversesId: original.id, type: 'corrective_entry' },
      select: { id: true },
    });
    if (already) {
      throw new Error(
        `transaction ${original.id} was already corrected by ${already.id}`,
      );
    }

    // Default: full reversal (opposite sign). Explicit amount for partials.
    const amount =
      input.amount != null ? input.amount : -original.amount;
    assertSignedAmount(amount);

    // A corrective entry never charges a NEW fee — it mirrors the original's
    // fee (pro-rated for a partial correction) and inherits its rate/mode
    // snapshot rather than re-resolving the rate (which may have changed
    // since). It also inverts direction — money moves the other way.
    const mirroredFee = mirrorAdminFee(
      { amount: original.amount, adminFee: original.adminFee },
      amount,
    );
    const direction = original.direction ? invertDirection(original.direction as TxDirection) : null;

    const correction = await tx.transaction.create({
      data: {
        type: 'corrective_entry',
        amount,
        description: input.description.trim(),
        category: input.category?.trim() || original.category || 'corrective_entry',
        date: input.date ?? new Date(),
        notes: input.notes ?? null,
        reversesId: original.id,
        // Inherit the original's scope so the pair nets within the same account.
        companyId: original.companyId,
        propertyId: original.propertyId,
        ownerId: original.ownerId,
        unitId: original.unitId,
        bookingId: original.bookingId,
        adminFee: mirroredFee,
        adminFeeRate: original.adminFeeRate,
        adminFeeMode: original.adminFeeMode,
        direction,
        counterpartyType: original.counterpartyType,
        counterpartyId: original.counterpartyId,
        counterpartyName: original.counterpartyName,
      },
    });

    return { correction, original };
  });

  console.log(
    `[LEDGER][CORRECTIVE] id=${result.correction.id} ` +
      `reverses=${result.original.id} amount=${result.correction.amount} ` +
      `origAmount=${result.original.amount}`,
  );

  return {
    correction: mapTransaction(result.correction),
    original: mapTransaction(result.original),
  };
}
