// VIORA — subscription-period sweep (cron)
//   GET/POST /api/subscriptions/cron/charge?secret=...
//
// Meant to be hit once a day by a scheduler. Billing is manual one-off
// charges (companies/[id]/subscribe) — no card is ever saved, so this cron
// never charges anything itself. Runs two independent sweeps:
//
// 1) Subscriptions (trialing or active) whose current period has ended
//    without a fresh manual payment: suspend the company and prompt the
//    owner to pay again.
//   - `cancelAtPeriodEnd` was set -> `applyCancellation` (subscription
//     `canceled`, company suspended `suspensionReason: 'canceled'`) —
//     intentional stop, unchanged from before.
//   - otherwise -> `suspendForRenewal` (subscription `past_due`, company
//     suspended `suspensionReason: 'payment_due'`) — the owner resumes by
//     calling companies/[id]/subscribe again (TrialExpiredScreen, shown via
//     the dashboard layout gate on this reason).
//
// 2) No-card free trials (self-serve /register signup, no Subscription row —
//   see POST /api/companies) whose trialEndsAt has lapsed without a plan being
//   chosen: suspended directly. Unlike an admin-suspended company, the
//   manager's login is left ACTIVE — they still need to sign in to see the
//   two-offer screen (subscribe / request a 30-day extension; see
//   TrialExpiredScreen + (dashboard)/layout.tsx).
//
// Optional protection: set CRON_SECRET and pass ?secret=... to authorize.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { createNotification, personalOrPlatform, safeNotify } from '@/lib/notifications/create';
import { isProductionRuntime } from '@/lib/settings/app-settings';
import type { Subscription, Company, Plan } from '@prisma/client';

export const dynamic = 'force-dynamic';

type DueSubscription = Subscription & { company: Company; plan: Plan };

async function handler(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      // Fail closed in production: `machine: 'cron'` means the proxy performs
      // no auth of its own, so a missing env var would leave this suspension
      // sweep open to anyone.
      if (isProductionRuntime()) return fail('cron_secret_not_configured', 503);
    } else if (url.searchParams.get('secret') !== secret) {
      return fail('unauthorized', 401);
    }

    const now = new Date();
    const due = (await prisma.subscription.findMany({
      where: {
        currentPeriodEnd: { lte: now },
        status: { in: ['trialing', 'active'] },
      },
      include: { company: true, plan: true },
    })) as DueSubscription[];

    let canceled = 0;
    let paymentDue = 0;

    for (const sub of due) {
      if (sub.cancelAtPeriodEnd) {
        await applyCancellation(sub);
        canceled++;
      } else {
        await suspendForRenewal(sub);
        paymentDue++;
      }
    }

    const trialsExpired = await suspendExpiredTrials(now);

    return ok({ processed: due.length, canceled, paymentDue, trialsExpired });
  });
}

/**
 * Suspend no-card trial companies whose trialEndsAt has lapsed. `status: {
 * not: 'suspended' }` is the idempotency guard — once suspended, a company
 * drops out of this query, so a company an admin later reactivates (clearing
 * trialEndsAt — see activateCompany) never gets re-caught here.
 */
async function suspendExpiredTrials(now: Date): Promise<number> {
  const expired = await prisma.company.findMany({
    where: {
      status: { not: 'suspended' },
      subscription: null,
      trialEndsAt: { lte: now },
    },
  });

  for (const company of expired) {
    await prisma.company.update({
      where: { id: company.id },
      data: { status: 'suspended', suspensionReason: 'trial_expired' },
    });

    const manager = await prisma.user.findFirst({
      where: { companyId: company.id },
      orderBy: { createdAt: 'asc' },
    });
    await safeNotify(() =>
      createNotification({
        type: 'trial_expired',
        // The company's manager, falling back to platform admins when the
        // company has no manager account. That fallback used to be
        // `userId: null`, which broadcast this company's billing state to
        // every other company on the platform.
        ...personalOrPlatform(manager?.id),
        title: 'Free trial ended',
        titleAr: 'انتهت الفترة التجريبية',
        message: `"${company.name}"'s free trial ended without a plan.`,
        messageAr: `انتهت الفترة التجريبية لشركة "${company.name}" دون اختيار باقة.`,
        actionUrl: '/dashboard',
      }),
    );
  }

  return expired.length;
}

/** End a subscription whose owner asked to cancel at period end. */
async function applyCancellation(sub: DueSubscription): Promise<void> {
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { status: 'canceled', canceledAt: new Date() },
  });
  await prisma.company.update({
    where: { id: sub.companyId },
    data: { status: 'suspended', suspensionReason: 'canceled' },
  });
  await notifyCompany(sub, {
    type: 'subscription_canceled',
    titleAr: 'انتهى اشتراكك',
    messageAr: `انتهى اشتراك "${sub.company.name}" بعد طلب الإلغاء. يمكنك الاشتراك من جديد في أي وقت.`,
  });
}

/**
 * A subscription's period elapsed with no manual renewal payment: suspend the
 * company and prompt the owner to pay again through companies/[id]/subscribe
 * (surfaced by TrialExpiredScreen via the dashboard layout gate on
 * suspensionReason 'payment_due'). No charge is attempted here — billing is
 * manual, one-off charges only.
 */
async function suspendForRenewal(sub: DueSubscription): Promise<void> {
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { status: 'past_due' },
  });
  await prisma.company.update({
    where: { id: sub.companyId },
    data: { status: 'suspended', suspensionReason: 'payment_due' },
  });
  await notifyCompany(sub, {
    type: 'subscription_payment_due',
    titleAr: 'انتهت فترة اشتراكك',
    messageAr: `انتهت فترة اشتراك "${sub.company.name}" في باقة ${sub.plan.name}. جدّد الآن للاستمرار في استخدام النظام.`,
  });
}

/**
 * Notify both the company's manager and the platform admins. The company copy
 * targets the manager user directly (so it isn't broadcast to every tenant);
 * the admin copy is a broadcast (userId=null) reusing the same event.
 */
async function notifyCompany(
  sub: DueSubscription,
  n: { type: 'subscription_payment_due' | 'subscription_canceled'; titleAr: string; messageAr: string },
): Promise<void> {
  const manager = await prisma.user.findFirst({
    where: { companyId: sub.companyId },
    orderBy: { createdAt: 'asc' },
  });
  await safeNotify(() =>
    createNotification({
      type: n.type,
      ...personalOrPlatform(manager?.id),
      title: n.titleAr,
      titleAr: n.titleAr,
      message: n.messageAr,
      messageAr: n.messageAr,
      actionUrl: '/payment-logs',
    }),
  );
}

export const GET = handler;
export const POST = handler;
