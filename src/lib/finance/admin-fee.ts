// VIORA — Administrative fee engine (المصاريف الإدارية)
//
// A percentage fee charged by the platform on money movements, routed through
// the ADMIN HUB. Two modes, chosen by direction (see `feeModeFor`):
//
//   on_top   — the fee is EXTRA, billed to the payer on top of `amount`.
//              Example: a 10,000 SAR charge becomes 10,400 owed by the payer;
//              the counterparty's account is untouched (see D2 in the plan —
//              the fee never moves a party balance).
//   deducted — the fee is INSIDE `amount`. The party's dues are discharged in
//              full at `amount`; they simply receive less cash.
//              Example: an owner settlement of 10,000 wires 9,600; the owner's
//              10,000 obligation is still fully settled.
//
// ROUNDING RULE (stated once, used everywhere): whole-SAR, half-up.
//   fee = Math.round(Math.abs(base) * clamp(rate, 0, 100) / 100)
// Identical to `commissionFromRule` in owner-payout.ts. Money on Transaction is
// a whole-SAR integer, so the fee is always exact — never Math.floor (loses
// company income), never Math.ceil (over-charges the payer). `Math.abs` on the
// base because `expense`/`commission` are stored as a positive magnitude while
// `settlement` is stored negative — the fee is computed on the MAGNITUDE and
// its sign/placement comes from the mode, never from the base's own sign.
//
// FEE-EXEMPT TYPES (commission, transfer, corrective_entry) — see FEE_EXEMPT_TYPES.
// A corrective_entry never charges a NEW fee; it mirrors the original row's
// fee via `mirrorAdminFee` so the pair nets to exactly zero.

import { prisma } from '@/lib/prisma';
import { getSetting, setSetting, SETTING_KEYS } from '@/lib/settings/app-settings';
import type { TransactionType, TxDirection, AdminFeeMode } from '@/types';

export const DEFAULT_ADMIN_FEE_RATE = 4; // percent
export const ADMIN_FEE_SETTING_KEY = SETTING_KEYS.adminFeeRate;

/**
 * Types that never carry an administrative fee:
 *  - commission: an internal allocation of cash a `revenue` row already
 *    captured — charging it too double-charges the same money.
 *  - transfer: an internal movement between the business's own accounts — no
 *    external party, so a fee here would manufacture income from nothing.
 *  - corrective_entry: never charges a NEW fee; it mirrors the original's fee
 *    (see mirrorAdminFee) so the reversal nets exactly.
 */
export const FEE_EXEMPT_TYPES: TransactionType[] = ['commission', 'transfer', 'corrective_entry'];

export function isFeeExempt(type: TransactionType): boolean {
  return FEE_EXEMPT_TYPES.includes(type);
}

/** Clamp a rate to a sane 0..100 percent; non-finite input falls back to the default. */
export function normalizeFeeRate(rate?: number | null): number {
  if (rate == null || !Number.isFinite(rate)) return DEFAULT_ADMIN_FEE_RATE;
  return Math.min(100, Math.max(0, rate));
}

/** PURE. Whole-SAR, half-up. See rounding rule in the file header. */
export function computeAdminFee(base: number, rate: number): number {
  const pct = normalizeFeeRate(rate);
  return Math.max(0, Math.round((Math.abs(base) * pct) / 100));
}

/** inbound -> on_top (billed extra to the payer); outbound -> deducted (taken from the payout). */
export function feeModeFor(direction: TxDirection): AdminFeeMode {
  return direction === 'inbound' ? 'on_top' : 'deducted';
}

export interface AppliedAdminFee {
  /** Magnitude, >= 0. */
  fee: number;
  /** Rate snapshot at the time of computation; null when exempt. */
  rate: number | null;
  mode: AdminFeeMode | null;
  /** on_top: |base| + fee   | deducted: |base| (fee is already inside it). */
  payerTotal: number;
  /** deducted: |base| - fee | on_top: |base| (counterparty is unaffected). */
  netToParty: number;
}

/**
 * Compute the fee for one transaction write. Fee-exempt types always return a
 * zeroed, unattributed result — callers must still persist `fee`/`rate`/`mode`
 * as returned (0 / null / null), never skip the fields.
 */
export function applyAdminFee(args: {
  base: number;
  rate: number;
  type: TransactionType;
  direction: TxDirection;
  /** Force a mode (e.g. settlePaidPayment pins 'deducted' — see plan D6/TODO(admin-fee)). */
  modeOverride?: AdminFeeMode;
}): AppliedAdminFee {
  const base = Math.abs(args.base);
  if (isFeeExempt(args.type)) {
    return { fee: 0, rate: null, mode: null, payerTotal: base, netToParty: base };
  }
  const mode = args.modeOverride ?? feeModeFor(args.direction);
  const rate = normalizeFeeRate(args.rate);
  const fee = computeAdminFee(base, rate);
  return {
    fee,
    rate,
    mode,
    payerTotal: mode === 'on_top' ? base + fee : base,
    netToParty: mode === 'deducted' ? base - fee : base,
  };
}

/** Flip inbound<->outbound — a corrective entry moves money the other way. */
export function invertDirection(direction: TxDirection): TxDirection {
  return direction === 'inbound' ? 'outbound' : 'inbound';
}

/**
 * Fee for a corrective entry: the NEGATION of the original's fee, pro-rated
 * when the correction is partial. Never exceeds the original fee's magnitude.
 * Returns 0 when the original's amount was 0 (nothing to pro-rate against).
 */
export function mirrorAdminFee(
  original: { amount: number; adminFee: number },
  correctionAmount: number,
): number {
  if (original.amount === 0 || original.adminFee === 0) return 0;
  const ratio = Math.min(1, Math.abs(correctionAmount) / Math.abs(original.amount));
  const mirrored = Math.round(Math.abs(original.adminFee) * ratio);
  return -Math.min(Math.abs(original.adminFee), mirrored);
}

// ---------------------------------------------------------------------------
// DB-backed rate resolution — Company override > app_settings > DEFAULT.
// ---------------------------------------------------------------------------

/** Resolve the effective administrative fee rate (percent). */
export async function resolveAdminFeeRate(companyId?: string | null): Promise<number> {
  if (companyId) {
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { adminFeeRate: true },
    });
    if (company?.adminFeeRate != null) return normalizeFeeRate(company.adminFeeRate);
  }
  const platform = await getSetting(ADMIN_FEE_SETTING_KEY);
  if (platform != null) {
    const parsed = Number(platform);
    if (Number.isFinite(parsed)) return normalizeFeeRate(parsed);
  }
  return DEFAULT_ADMIN_FEE_RATE;
}

/** Persist the platform-wide administrative fee rate (percent, 0..100). */
export async function setAdminFeeRate(rate: number, updatedBy?: string | null): Promise<void> {
  const normalized = normalizeFeeRate(rate);
  await setSetting(ADMIN_FEE_SETTING_KEY, String(normalized), updatedBy);
}
