// VIORA — payment amount helpers
//
// Computes how much of a booking has been paid and what remains, in halalas
// (the smallest currency unit, matching Tap). The booking total is stored
// in major units (SAR), so we convert to halalas here.

export interface BookingPaymentSummary {
  /** Booking total in halalas. */
  totalMinor: number;
  /** Sum of paid payments in halalas. */
  paidMinor: number;
  /** Outstanding balance in halalas (never negative). */
  remainingMinor: number;
  /**
   * How much of `paidMinor` exceeds `totalMinor` — 0 when not overpaid.
   * Happens when a booking's total is lowered (discount, date shortened...)
   * AFTER it was already paid in full; `remainingMinor` alone clamps to 0
   * and hides this, so screens should check `overpaidMinor` separately.
   */
  overpaidMinor: number;
}

/** A minimal shape of a payment row for summing paid amounts. */
export interface PaidPaymentLike {
  amount: number; // halalas
  status: string;
}

/** Major-unit booking total -> halalas. */
export function totalMinorFromBooking(totalMajor: number): number {
  return Math.round((totalMajor || 0) * 100);
}

/** Summarise paid / remaining for a booking given its payments. */
export function summarizeBookingPayments(
  totalMajor: number,
  payments: PaidPaymentLike[],
): BookingPaymentSummary {
  const totalMinor = totalMinorFromBooking(totalMajor);
  const paidMinor = payments
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + (p.amount || 0), 0);
  const remainingMinor = Math.max(totalMinor - paidMinor, 0);
  const overpaidMinor = Math.max(paidMinor - totalMinor, 0);
  return { totalMinor, paidMinor, remainingMinor, overpaidMinor };
}

/**
 * Amount (halalas) a new payment link collects. With an explicit `customMinor`,
 * that amount; otherwise the booking's outstanding balance — a link is always
 * ONE payment that settles what remains. Never the total after a partial
 * payment (the historical overcharge bug), since `remainingMinor` already
 * subtracts what was paid. Null when there is nothing valid to charge.
 */
export function resolveAmountMinor(
  summary: BookingPaymentSummary,
  customMinor?: number,
): number | null {
  if (typeof customMinor === 'number') {
    return customMinor > 0 ? Math.round(customMinor) : null;
  }
  return summary.remainingMinor > 0 ? summary.remainingMinor : null;
}
