// VIORA — Transactions collection API
//   GET  /api/transactions               -> list all transactions
//   POST /api/transactions               -> create a transaction

import { prisma } from '@/lib/prisma';
import { mapTransaction } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, MATCH_NONE, type RequestScope } from '@/lib/auth/scope';
import { applyAdminFee, resolveAdminFeeRate } from '@/lib/finance/admin-fee';
import { deriveCounterparty, directionForType } from '@/lib/finance/counterparty';
import { totalMinorFromBooking } from '@/lib/payments/amounts';
import { voidStaleLinks, voidPaymentsWithProvider } from '@/lib/payments/void';
import {
  createNotification,
  safeNotify,
  paymentPaidNotification,
  propertyScope,
} from '@/lib/notifications/create';
import { formatAmount } from '@/lib/messages/templates';
import { runAutomation } from '@/lib/automation/engine';
import { mapBooking } from '@/lib/data/mappers';
import type { Transaction } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * "Payment received" side effects for a manually-recorded (cash) payment:
 * the in-app notification and the `payment_completed` automation rules, the
 * same two an electronic payment gets from settlePaidPayment. Never throws —
 * a failed alert must not fail the transaction the operator just recorded.
 */
async function notifyManualPayment(
  paymentId: string,
  bookingId: string,
  amountMinor: number,
): Promise<void> {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { unit: { include: { property: true } } },
    });
    if (!booking) return;
    const companyId = booking.unit?.property?.companyId ?? null;
    await safeNotify(() =>
      createNotification(
        paymentPaidNotification({
          guestName: booking.guestName,
          amount: formatAmount(amountMinor, 'SAR'),
          scope: propertyScope(booking.propertyId, companyId),
        }),
      ),
    );
    await runAutomation('payment_completed', mapBooking(booking)).catch(() => 0);
  } catch (err) {
    console.error(`[transactions] manual payment ${paymentId} side effects failed:`, err);
  }
}

/**
 * Tenant scoping for transactions: an owner sees the transactions of their
 * own properties, an operator (or executor supervisor) those of the
 * properties its company manages, admin sees everything.
 */
function transactionWhere(
  scope: RequestScope | null,
): Record<string, unknown> | { id: string } | undefined {
  if (!scope) return MATCH_NONE;
  if (scope.isAdmin) return undefined;
  if (scope.role === 'owner') return { property: { ownerId: scope.userId } };
  if (scope.companyId && (!scope.isExecutor || scope.isSupervisor)) {
    return { property: { companyId: scope.companyId } };
  }
  return MATCH_NONE;
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    // Transactions are visible only when their property belongs to the tenant.
    const rows = await prisma.transaction.findMany({
      where: transactionWhere(scope),
      orderBy: { date: 'desc' },
    });
    return ok(rows.map(mapTransaction));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const body = await parseBody<Partial<Transaction>>(req);
    if (!body?.propertyId || !body?.ownerId || !body?.type || body?.amount === undefined) {
      return fail('missing_fields');
    }

    const property = await prisma.property.findUnique({
      where: { id: body.propertyId },
      select: { companyId: true },
    });
    if (!property) return fail('property_not_found', 404);

    // Tenant guard: a non-admin may only record transactions on their own
    // company's properties.
    if (scope && !scope.isAdmin) {
      if (!scope.companyId || property.companyId !== scope.companyId) {
        return fail('forbidden', 403);
      }
    }

    // Administrative fee + counterparty are always SERVER-computed — a client
    // may suggest a counterparty (counterpartyType/Id/Name) but never the fee
    // itself (adminFee/adminFeeRate/adminFeeMode on the body are ignored).
    const direction = body.direction ?? directionForType(body.type, body.amount);
    const rate = await resolveAdminFeeRate(property.companyId);
    const applied = applyAdminFee({ base: body.amount, rate, type: body.type, direction });
    const counterparty = await deriveCounterparty({
      type: body.type,
      explicit:
        body.counterpartyType && body.counterpartyId
          ? { type: body.counterpartyType, id: body.counterpartyId, name: body.counterpartyName }
          : null,
      ownerId: body.ownerId,
      propertyId: body.propertyId,
      bookingId: body.bookingId,
      amount: body.amount,
    });

    const transactionData = {
      ...(body.id ? { id: body.id } : {}),
      type: body.type,
      amount: body.amount,
      description: body.description ?? '',
      category: body.category ?? '',
      date: body.date ? new Date(body.date) : new Date(),
      ownerId: body.ownerId,
      propertyId: body.propertyId,
      unitId: body.unitId ?? null,
      bookingId: body.bookingId ?? null,
      companyId: property.companyId,
      adminFee: applied.fee,
      adminFeeRate: applied.rate,
      adminFeeMode: applied.mode,
      direction,
      counterpartyType: counterparty.type,
      counterpartyId: counterparty.id,
      counterpartyName: counterparty.name,
    };

    // A manually-logged revenue entry tied to a booking (e.g. cash collected
    // in person) is, from the guest's perspective, a payment — but this route
    // never used to create a Payment row, so it stayed invisible to the
    // Payments module (which only reads Payment, never Transaction — see
    // summarizeBookingPayments in @/lib/payments/amounts). Create both rows
    // atomically so Payment stays the single source of truth for "is this
    // booking paid" and every existing reader keeps working unchanged.
    const isBookingRevenue = body.type === 'revenue' && !!body.bookingId && body.amount > 0;
    if (isBookingRevenue) {
      const amountMinor = totalMinorFromBooking(body.amount as number);
      const { transaction: created, paymentId, voided } = await prisma.$transaction(async (tx) => {
        const payment = await tx.payment.create({
          data: {
            amount: amountMinor,
            currency: 'SAR',
            description: body.description || 'دفعة نقدية يدوية',
            status: 'paid',
            type: 'custom',
            provider: 'manual',
            // Without this the row is indistinguishable from a card payment
            // whose method the gateway never reported.
            method: 'cash',
            paidAt: transactionData.date,
            createdBy: scope?.userId ?? null,
            bookingId: body.bookingId as string,
          },
        });
        const transaction = await tx.transaction.create({
          data: { ...transactionData, sourcePaymentId: payment.id },
        });
        // The balance just moved: a live link minted for the OLD balance would
        // now overcharge, and (one link per booking) block a correct one.
        const voided = await voidStaleLinks(tx, body.bookingId as string);
        return { transaction, paymentId: payment.id, voided };
      });
      await voidPaymentsWithProvider(voided);

      // The same side effects an electronic payment gets. settlePaidPayment()
      // cannot be reused here: the revenue Transaction is already written
      // inside the $transaction above, so its idempotency insert would hit the
      // unique constraint and return early — before the notification and the
      // automation. Cash used to therefore fire neither, which silently
      // skipped the `payment_completed` rules (the WhatsApp thank-you).
      await notifyManualPayment(paymentId, body.bookingId as string, amountMinor);

      return ok(mapTransaction(created), { status: 201 });
    }

    const created = await prisma.transaction.create({ data: transactionData });
    return ok(mapTransaction(created), { status: 201 });
  });
}
