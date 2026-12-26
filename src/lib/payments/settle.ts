// VIORA — settle a paid payment
//
// Idempotent side-effects when a payment transitions to 'paid':
//   1) record a revenue Transaction (once, keyed off the payment id),
//   2) create a "payment received" notification.
// Safe to call from both the status-refresh route and the webhook.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  createNotification,
  safeNotify,
  paymentPaidNotification,
  paymentFailedNotification,
  paymentAfterCancelNotification,
  personalOrPlatform,
  propertyScope,
  type CompanyScope,
} from '@/lib/notifications/create';
import { formatAmount } from '@/lib/messages/templates';
import { runAutomation } from '@/lib/automation/engine';
import { mapBooking } from '@/lib/data/mappers';
import { activateCompany } from '@/lib/onboarding/activate';
import { addOneMonth } from '@/lib/subscriptions/billing';
import { applyAdminFee, resolveAdminFeeRate } from '@/lib/finance/admin-fee';
import { deriveCounterparty } from '@/lib/finance/counterparty';

/** Postgres unique-violation error code, as surfaced by Prisma. */
const UNIQUE_VIOLATION = 'P2002';

export async function settlePaidPayment(paymentId: string): Promise<void> {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      booking: { include: { unit: { include: { property: true } } } },
      company: true,
    },
  });
  if (!payment || payment.status !== 'paid') return;

  // A subscribe/renewal charge (companies/[id]/subscribe): activate the
  // subscription for one more month and open the company instantly.
  if (payment.type === 'subscription' && payment.subscriptionId) {
    await settleSubscriptionCharge(payment.id, payment.subscriptionId);
    return;
  }

  // Legacy plan-first subscription payments (no subscriptionId): mark the
  // company as paid, awaiting manual admin activation.
  if (payment.type === 'subscription' && payment.company) {
    await settleSubscriptionPayment(payment.id, payment.company.id, payment.company.name);
    return;
  }

  const booking = payment.booking;
  const amountMajor = Math.round(payment.amount / 100);
  const amountStr = formatAmount(payment.amount, payment.currency);

  // 1) Revenue transaction — idempotent via a DB unique constraint
  // (Transaction.sourcePaymentId), not a check-then-act read. Two concurrent
  // calls (webhook retry racing another webhook retry, or a webhook racing a
  // manual GET /api/payments/[id] refresh) can both reach this point; only
  // one INSERT wins, the other hits a unique violation and is swallowed.
  // `inserted` tracks whether *this* call was the one that won, so the
  // notification/automation below only fire once per payment.
  // No booking case never had a revenue Transaction to record; treat it as
  // "settled" so the notification below still fires (unchanged behavior).
  let inserted = !booking;
  if (booking) {
    const tag = `[pay:${payment.id}]`;
    const companyId = booking.unit?.property?.companyId ?? null;
    const rate = await resolveAdminFeeRate(companyId);
    // TODO(admin-fee): this books the fee as DEDUCTED from the cash that
    // actually landed, not ON TOP of what the guest paid — because nothing
    // in this batch grosses up the payment link itself, so `payment.amount`
    // is exactly what arrived in the bank. Once the payment-creation path
    // adds the fee to the guest-facing charge, flip modeOverride to 'on_top'.
    const applied = applyAdminFee({
      base: amountMajor,
      rate,
      type: 'revenue',
      direction: 'inbound',
      modeOverride: 'deducted',
    });
    const counterparty = await deriveCounterparty({
      type: 'revenue',
      ownerId: booking.ownerId,
    });
    try {
      await prisma.transaction.create({
        data: {
          type: 'revenue',
          amount: amountMajor,
          description: `دفعة إلكترونية — ${booking.guestName} ${tag}`,
          category: 'payment',
          date: payment.paidAt ?? new Date(),
          ownerId: booking.ownerId,
          propertyId: booking.propertyId,
          unitId: booking.unitId,
          bookingId: booking.id,
          companyId,
          adminFee: applied.fee,
          adminFeeRate: applied.rate,
          adminFeeMode: applied.mode,
          direction: 'inbound',
          counterpartyType: counterparty.type,
          counterpartyId: counterparty.id,
          counterpartyName: counterparty.name,
          sourcePaymentId: payment.id,
        },
      });
      inserted = true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === UNIQUE_VIOLATION) {
        // Another concurrent call already recorded this payment's revenue
        // transaction — expected under retry/race conditions, not an error.
        console.warn(`[payments] revenue transaction for ${payment.id} already recorded, skipping duplicate settle`);
      } else {
        console.error('[payments] failed to record revenue transaction:', err);
      }
    }
  }

  // A racing duplicate call that lost the unique-constraint race already had
  // its revenue transaction recorded by the winner — skip notification/automation
  // so they don't double-fire for the same payment.
  if (!inserted) return;

  // 2) Notification — scoped to the company that owns the booked property.
  // A payment with no booking (rare: a standalone charge) has no property to
  // key on, so it falls back to the company recorded on the payment itself.
  // If neither exists there is no tenant to address and the broadcast is
  // skipped — it used to go to every company on the platform.
  const notifyScope = booking
    ? propertyScope(booking.propertyId, booking.unit?.property?.companyId)
    : payment.companyId
      ? { companyId: payment.companyId }
      : null;
  if (notifyScope) {
    await safeNotify(() =>
      createNotification(
        paymentPaidNotification({
          guestName: booking?.guestName ?? 'ضيف',
          amount: amountStr,
          scope: notifyScope,
        }),
      ),
    );
  }

  // 3) Automation — fire 'payment_completed' rules for the booking. Gated on
  // `inserted` above so a racing duplicate settle() call never double-fires it.
  if (booking) {
    await runAutomation('payment_completed', mapBooking(booking)).catch(() => 0);
  }
}

/**
 * Resolve the tenant a payment's alert belongs to: through its booking's
 * property (guest payments) or the payment's own company (subscriptions).
 * Returns null when there is no tenant to address — better silent than a
 * platform-wide broadcast.
 */
async function paymentAlertScope(
  paymentId: string,
): Promise<{ scope: CompanyScope; guestName: string; amount: string } | null> {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { booking: { include: { unit: { include: { property: true } } } } },
  });
  if (!payment) return null;
  const booking = payment.booking;
  const scope: CompanyScope | null = booking
    ? propertyScope(booking.propertyId, booking.unit?.property?.companyId)
    : payment.companyId
      ? { companyId: payment.companyId }
      : null;
  if (!scope) return null;
  return {
    scope,
    guestName: booking?.guestName ?? 'ضيف',
    amount: formatAmount(payment.amount, payment.currency),
  };
}

/**
 * Tell the company a payment attempt failed. Previously a failed webhook (or
 * status refresh) just updated the row and nobody was told, so an operator only
 * discovered it by opening the payments screen. Called from the webhook route
 * and refreshPaymentStatus, both gated on an actual transition into 'failed' —
 * the two could still race into a duplicate alert, which is a far smaller
 * problem than silence and needs no unique constraint to be safe.
 */
export async function notifyPaymentFailed(paymentId: string): Promise<void> {
  const ctx = await paymentAlertScope(paymentId);
  if (!ctx) return;
  await safeNotify(() =>
    createNotification(
      paymentFailedNotification({ guestName: ctx.guestName, amount: ctx.amount, scope: ctx.scope }),
    ),
  );
}

/**
 * Tell the company that money arrived on a link they had already cancelled.
 * The payment IS recorded (the cash is real); this makes the follow-up
 * decision — refund or reinstate — visible instead of silent.
 */
export async function notifyPaymentAfterCancel(paymentId: string): Promise<void> {
  const ctx = await paymentAlertScope(paymentId);
  if (!ctx) return;
  await safeNotify(() =>
    createNotification(
      paymentAfterCancelNotification({ guestName: ctx.guestName, amount: ctx.amount, scope: ctx.scope }),
    ),
  );
}

/**
 * Settle a paid SUBSCRIPTION payment for a company.
 *
 * The company has now paid for its plan, so we record the payment reference and
 * move it to `pending` — "paid, awaiting admin activation". The admin opens the
 * system from the onboarding panel (which creates the manager account and flips
 * the company to `active`). We do NOT auto-activate so a human always confirms
 * the contract. Idempotent: re-running for an already-active company is a no-op.
 */
export async function settleSubscriptionPayment(
  paymentId: string,
  companyId: string,
  companyName: string,
): Promise<void> {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) return;
  if (company.status === 'active') return; // already opened

  await prisma.company
    .update({
      where: { id: companyId },
      data: { status: 'pending', paymentId },
    })
    .catch((err) =>
      console.error('[payments] failed to mark company as paid:', err),
    );

  await safeNotify(() =>
    createNotification({
      type: 'company_paid',
      title: 'Subscription paid',
      titleAr: 'تم دفع الاشتراك',
      message: `"${companyName}" paid its subscription. Ready to activate.`,
      messageAr: `سدّدت شركة "${companyName}" اشتراكها. جاهزة للتفعيل.`,
      actionUrl: '/onboarding',
      // Awaits a manual admin activation — addressed to admins, not the tenant.
      audience: 'platform',
    }),
  );
}

/**
 * Settle a paid subscribe/renewal charge (companies/[id]/subscribe) — no
 * saved card involved, this Payment IS the money for one month. Activates the
 * subscription for one more month and opens the company instantly (matches
 * the previously-confirmed "instant activation" policy). Callers
 * (webhook/route.ts, payments/[id]/route.ts) only invoke this on the one
 * transition to `paid`, so it never double-runs for the same Payment.
 */
async function settleSubscriptionCharge(paymentId: string, subscriptionId: string): Promise<void> {
  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: { company: true, plan: true },
  });
  if (!subscription) return;

  const wasTrialing = subscription.status === 'trialing';
  const now = new Date();
  await prisma.subscription.update({
    where: { id: subscription.id },
    data: {
      status: 'active',
      currentPeriodStart: now,
      currentPeriodEnd: addOneMonth(now),
      failedAttempts: 0,
    },
  });

  const activation = await activateCompany(subscription.companyId);
  if (!activation.ok) {
    console.error(`[payments] failed to activate company ${subscription.companyId} after payment ${paymentId}: ${activation.error}`);
    return;
  }

  // Notify the company's manager directly — activation is automatic here, no
  // admin action needed (unlike the legacy plan-first path above).
  const companyName = subscription.company.name;
  const manager = await prisma.user.findFirst({
    where: { companyId: subscription.companyId },
    orderBy: { createdAt: 'asc' },
  });
  await safeNotify(() =>
    createNotification({
      type: wasTrialing ? 'company_paid' : 'subscription_renewed',
      ...personalOrPlatform(manager?.id),
      title: wasTrialing ? 'Subscription activated' : 'Subscription renewed',
      titleAr: wasTrialing ? 'تم تفعيل الاشتراك' : 'تم تجديد الاشتراك',
      message: `"${companyName}" paid for ${subscription.plan.name}.`,
      messageAr: wasTrialing
        ? `اشتركت شركة "${companyName}" في باقة ${subscription.plan.name} وتم تفعيل حسابها فوراً.`
        : `جدّدت شركة "${companyName}" اشتراكها في باقة ${subscription.plan.name}.`,
      actionUrl: '/payment-logs',
    }),
  );
}
