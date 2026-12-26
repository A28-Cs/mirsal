// VIORA — void unpaid payment links when their booking is cancelled.
//
// A cancelled booking must not leave a still-payable link behind: a guest who
// still has the checkout URL (SMS/email already sent) could pay a stay that
// no longer exists, and the webhook would silently record it as revenue (see
// settlePaidPayment). This only ever touches `initiated` Payment rows — an
// already-`paid` payment is a refund decision, not a void, and is
// deliberately left untouched here.

import type { Prisma, PrismaClient } from '@prisma/client';
import { resolvePaymentProvider } from '@/lib/payments/provider';
import { summarizeBookingPayments } from '@/lib/payments/amounts';

/** Either the top-level Prisma client or a `$transaction` callback's `tx`. */
type Db = PrismaClient | Prisma.TransactionClient;

export interface VoidedPayment {
  id: string;
  provider: string;
  providerId: string | null;
}

/**
 * Cancel every `initiated` (unpaid) Payment row for a booking. Safe to call
 * inside an existing `$transaction` (pass `tx`) or standalone (pass the plain
 * `prisma` client). Returns the rows that were voided so the caller can
 * best-effort void them with the provider too (a network call — do that
 * AFTER any DB transaction this runs inside has committed).
 */
export async function voidInitiatedPayments(
  db: Db,
  bookingId: string,
): Promise<VoidedPayment[]> {
  const toVoid = await db.payment.findMany({
    where: { bookingId, status: 'initiated' },
    select: { id: true, provider: true, providerId: true },
  });
  if (toVoid.length === 0) return [];

  await db.payment.updateMany({
    where: { id: { in: toVoid.map((p) => p.id) } },
    data: { status: 'canceled' },
  });

  return toVoid;
}

/**
 * Best-effort provider-side void for a batch of already-DB-voided payments.
 * Never throws — a provider without `voidPayment` support (feature-detected)
 * or an unreachable API just leaves the hosted link technically alive while
 * VIORA itself no longer honors it (the DB-side void already happened).
 * Call this AFTER any surrounding DB transaction has committed — it makes
 * outbound network calls and does not belong inside one.
 */
export async function voidPaymentsWithProvider(payments: VoidedPayment[]): Promise<void> {
  if (payments.length === 0) return;
  // requireEnabled:false — voiding a link that already exists at the gateway
  // must keep working even after an admin switches payments off; otherwise a
  // cancelled booking leaves a still-payable link behind.
  const provider = await resolvePaymentProvider({ requireEnabled: false });
  for (const p of payments) {
    if (!p.providerId) continue;
    await provider.voidPayment?.(p.providerId).catch(() => null);
  }
}

/**
 * Void any still-payable (`initiated`) link whose amount no longer matches
 * the booking's outstanding balance — i.e. the balance moved underneath it
 * (a cash payment was recorded, the total was edited, nothing is owed any
 * more). ONE link per booking (2026-08-21) means such a stale link would
 * otherwise both overcharge the guest AND block the operator from minting a
 * correct one. The booking card then shows "أُلغي رابط الدفع السابق — يمكنك
 * إنشاء رابط جديد". Same contract as `voidInitiatedPayments`: DB-only, safe
 * inside a `$transaction`; hand the result to `voidPaymentsWithProvider`
 * after commit. Pass `totalMajor` when the caller is mid-update and the row's
 * stored total is not yet the effective one.
 */
export async function voidStaleLinks(
  db: Db,
  bookingId: string,
  totalMajor?: number,
): Promise<VoidedPayment[]> {
  const rows = await db.payment.findMany({
    where: { bookingId },
    select: { id: true, provider: true, providerId: true, amount: true, status: true },
  });
  const live = rows.filter((p) => p.status === 'initiated');
  if (live.length === 0) return [];

  let total = totalMajor;
  if (total === undefined) {
    const booking = await db.booking.findUnique({ where: { id: bookingId }, select: { totalAmount: true } });
    if (!booking) return [];
    total = booking.totalAmount;
  }
  const { remainingMinor } = summarizeBookingPayments(total, rows);
  const stale = live.filter((p) => remainingMinor <= 0 || p.amount !== remainingMinor);
  if (stale.length === 0) return [];

  await db.payment.updateMany({
    where: { id: { in: stale.map((p) => p.id) } },
    data: { status: 'canceled' },
  });
  return stale.map(({ id, provider, providerId }) => ({ id, provider, providerId }));
}
