// VIORA — Transfers & Owner Settlements service (متابعة التحويلات)
//
// Tracks money MOVING — as opposed to earned/spent — in two flavours:
//
//   • internal        — between two internal business accounts (e.g. operating
//                        → escrow). No P&L impact; recorded for auditability.
//   • owner_settlement — a payout of net dues to a property owner. This DOES
//                        touch the ledger: we post a `settlement` transaction
//                        (negative = money leaving the business to the owner)
//                        so the owner's running balance in the Consolidated
//                        Ledger decreases by exactly what we paid.
//
// Every write goes through prisma.$transaction so the Transfer row and its
// ledger side-effects are all-or-nothing — you never end up with a payout
// recorded but the ledger not decremented (or vice-versa).
//
// Lifecycle: a transfer is created `pending`, then `completeTransfer` marks it
// `completed` (executedAt set). Internal transfers may be created already
// completed via `execute: true`.

import { prisma } from '@/lib/prisma';
import { mapTransfer } from '@/lib/data/mappers';
import { applyAdminFee, resolveAdminFeeRate } from '@/lib/finance/admin-fee';
import { deriveCounterparty } from '@/lib/finance/counterparty';
import type { Prisma } from '@prisma/client';
import type { Transfer } from '@/types';

function assertPositiveAmount(amount: number): void {
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
    throw new Error('transfer amount must be a positive integer (whole SAR)');
  }
}

// ---------------------------------------------------------------------------
// 1) Internal transfer between two business accounts.
// ---------------------------------------------------------------------------

export interface InternalTransferInput {
  amount: number;
  fromAccount: string;
  toAccount: string;
  description: string;
  companyId?: string | null;
  reference?: string;
  notes?: string;
  createdBy?: string;
  /** When true, the transfer is created as `completed` (executedAt = now). */
  execute?: boolean;
}

export async function recordInternalTransfer(
  input: InternalTransferInput,
): Promise<Transfer> {
  assertPositiveAmount(input.amount);
  if (!input.fromAccount?.trim() || !input.toAccount?.trim()) {
    throw new Error('fromAccount and toAccount are required');
  }
  if (input.fromAccount.trim() === input.toAccount.trim()) {
    throw new Error('fromAccount and toAccount must differ');
  }

  const row = await prisma.$transaction(async (tx) => {
    return tx.transfer.create({
      data: {
        type: 'internal',
        status: input.execute ? 'completed' : 'pending',
        amount: input.amount,
        fromAccount: input.fromAccount.trim(),
        toAccount: input.toAccount.trim(),
        description: input.description?.trim() || 'internal transfer',
        companyId: input.companyId ?? null,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        createdBy: input.createdBy ?? null,
        executedAt: input.execute ? new Date() : null,
      },
    });
  });

  console.log(
    `[TRANSFER][INTERNAL] id=${row.id} ${row.fromAccount}->${row.toAccount} ` +
      `amount=${row.amount} status=${row.status}`,
  );
  return mapTransfer(row);
}

// ---------------------------------------------------------------------------
// 2) Owner settlement payout (touches the ledger).
// ---------------------------------------------------------------------------

export interface OwnerSettlementInput {
  ownerId: string;
  /** Whole-SAR amount being paid out (positive). */
  amount: number;
  /** Account funds leave (e.g. 'operating'). */
  fromAccount?: string;
  /** Owner payout account label (default derived from ownerId). */
  toAccount?: string;
  description?: string;
  companyId?: string | null;
  /** Property to attribute the settlement ledger entry to (optional). */
  propertyId?: string | null;
  reference?: string;
  notes?: string;
  createdBy?: string;
  /**
   * OwnerAccount ids to mark `paidOut` as part of this settlement (optional).
   * Marked atomically with the payout so we never pay without flagging.
   */
  settleAccountIds?: string[];
  /** Create already-executed (completed) instead of pending. Default true. */
  execute?: boolean;
}

export interface OwnerSettlementResult {
  transfer: Transfer;
  /** Id of the `settlement` ledger transaction posted. */
  ledgerTxId: string;
  /** How many OwnerAccount rows were flagged paidOut. */
  accountsSettled: number;
  /** Pre-fee amount the owner was entitled to (== input.amount). */
  grossAmount: number;
  /** Administrative fee deducted from the settlement. */
  adminFee: number;
  /** Amount actually wired to the owner (grossAmount − adminFee). */
  netAmount: number;
}

export async function recordOwnerSettlement(
  input: OwnerSettlementInput,
): Promise<OwnerSettlementResult> {
  assertPositiveAmount(input.amount);
  if (!input.ownerId?.trim()) throw new Error('ownerId is required');

  const execute = input.execute ?? true;
  const fromAccount = (input.fromAccount ?? 'operating').trim();
  const toAccount = (input.toAccount ?? `owner:${input.ownerId}`).trim();
  const description =
    input.description?.trim() || `تسوية مستحقات المالك ${input.ownerId}`;

  // The administrative fee is DEDUCTED here (the owner bears it to receive
  // their money) — the owner's obligation is still discharged in FULL at
  // `input.amount`; only the wired cash (Transfer.amount) shrinks.
  const rate = await resolveAdminFeeRate(input.companyId ?? null);
  const applied = applyAdminFee({
    base: input.amount,
    rate,
    type: 'settlement',
    direction: 'outbound',
  });
  if (applied.netToParty <= 0) {
    throw new Error(
      `administrative fee (${applied.fee}) would consume the entire settlement (${input.amount})`,
    );
  }
  const counterparty = await deriveCounterparty({ type: 'settlement', ownerId: input.ownerId });

  const result = await prisma.$transaction(async (tx) => {
    // 2a) Ledger side: a `settlement` entry. NEGATIVE amount because money is
    // leaving the business to the owner — this decreases the owner's balance
    // owed in the Consolidated Ledger. The full gross is posted (not the
    // fee-reduced net) so the owner's obligation is discharged in full; only
    // the Transfer below carries the fee-reduced cash that actually moved.
    const ledgerTx = await tx.transaction.create({
      data: {
        type: 'settlement',
        amount: -Math.abs(input.amount),
        description,
        category: 'owner_settlement',
        date: new Date(),
        notes: input.notes ?? null,
        companyId: input.companyId ?? null,
        ownerId: input.ownerId,
        propertyId: input.propertyId ?? null,
        adminFee: applied.fee,
        adminFeeRate: applied.rate,
        adminFeeMode: applied.mode,
        direction: 'outbound',
        counterpartyType: counterparty.type,
        counterpartyId: counterparty.id,
        counterpartyName: counterparty.name,
      },
      select: { id: true },
    });

    // 2b) The Transfer record, linked to the ledger entry it produced.
    // `amount` is the NET actually wired; `grossAmount` is the pre-fee figure.
    const transfer = await tx.transfer.create({
      data: {
        type: 'owner_settlement',
        status: execute ? 'completed' : 'pending',
        amount: applied.netToParty,
        grossAmount: input.amount,
        adminFee: applied.fee,
        fromAccount,
        toAccount,
        ownerId: input.ownerId,
        companyId: input.companyId ?? null,
        reference: input.reference ?? null,
        description,
        notes: input.notes ?? null,
        createdBy: input.createdBy ?? null,
        ledgerTxIds: [ledgerTx.id],
        executedAt: execute ? new Date() : null,
      },
    });

    // 2c) Flag the settled OwnerAccount rows (owner-scoped for safety).
    let accountsSettled = 0;
    if (input.settleAccountIds?.length) {
      const upd = await tx.ownerAccount.updateMany({
        where: {
          id: { in: input.settleAccountIds },
          ownerId: input.ownerId,
          paidOut: false,
        },
        data: { paidOut: true, paidAt: new Date() },
      });
      accountsSettled = upd.count;
    }

    return { transfer, ledgerTxId: ledgerTx.id, accountsSettled };
  });

  console.log(
    `[TRANSFER][SETTLEMENT] id=${result.transfer.id} owner=${input.ownerId} ` +
      `gross=${input.amount} fee=${applied.fee} net=${applied.netToParty} ` +
      `ledgerTx=${result.ledgerTxId} accountsSettled=${result.accountsSettled} ` +
      `status=${result.transfer.status}`,
  );

  return {
    transfer: mapTransfer(result.transfer),
    ledgerTxId: result.ledgerTxId,
    accountsSettled: result.accountsSettled,
    grossAmount: input.amount,
    adminFee: applied.fee,
    netAmount: applied.netToParty,
  };
}

// ---------------------------------------------------------------------------
// Lifecycle helpers.
// ---------------------------------------------------------------------------

/** Move a pending transfer to `completed` (idempotent). */
export async function completeTransfer(transferId: string): Promise<Transfer> {
  const row = await prisma.$transaction(async (tx) => {
    const existing = await tx.transfer.findUnique({ where: { id: transferId } });
    if (!existing) throw new Error(`transfer not found: ${transferId}`);
    if (existing.status === 'completed') return existing;
    if (existing.status !== 'pending') {
      throw new Error(`cannot complete a ${existing.status} transfer`);
    }
    return tx.transfer.update({
      where: { id: transferId },
      data: { status: 'completed', executedAt: new Date() },
    });
  });
  return mapTransfer(row);
}

/** List transfers (optionally scoped). Newest first. */
export async function listTransfers(filter?: {
  companyId?: string | null;
  ownerId?: string;
  type?: Transfer['type'];
  status?: Transfer['status'];
}): Promise<Transfer[]> {
  const where: Prisma.TransferWhereInput = {};
  if (filter?.companyId !== undefined) where.companyId = filter.companyId;
  if (filter?.ownerId) where.ownerId = filter.ownerId;
  if (filter?.type) where.type = filter.type;
  if (filter?.status) where.status = filter.status;

  const rows = await prisma.transfer.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapTransfer);
}
