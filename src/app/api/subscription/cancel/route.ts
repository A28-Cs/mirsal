// VIORA — cancel the caller's own company subscription
//   POST /api/subscription/cancel
//
// Company-scoped, self-serve. Cancellation takes effect at PERIOD END: we only
// flag `cancelAtPeriodEnd` so the company keeps full access until the paid
// period they've already covered runs out. The daily billing cron then ends the
// subscription and suspends the company once currentPeriodEnd is reached.
//
// Undo: POST again is idempotent; re-subscribing is a separate flow.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { mapSubscription } from '@/lib/data/mappers';
import { createNotification, safeNotify } from '@/lib/notifications/create';

export const dynamic = 'force-dynamic';

export async function POST() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope?.companyId) return fail('forbidden', 403);

    const sub = await prisma.subscription.findUnique({
      where: { companyId: scope.companyId },
      include: { plan: true, company: true },
    });
    if (!sub) return fail('subscription_not_found', 404);
    if (sub.status === 'canceled' || sub.status === 'past_due') {
      return fail('not_cancelable', 409);
    }

    const updated = await prisma.subscription.update({
      where: { id: sub.id },
      data: { cancelAtPeriodEnd: true, canceledAt: new Date() },
      include: { plan: true },
    });

    await safeNotify(() =>
      createNotification({
        type: 'subscription_canceled',
        title: 'Subscription cancellation scheduled',
        titleAr: 'تم جدولة إلغاء الاشتراك',
        message: `"${sub.company.name}" scheduled cancellation at period end.`,
        messageAr: `طلبت شركة "${sub.company.name}" إلغاء الاشتراك في نهاية الفترة الحالية.`,
        actionUrl: '/onboarding',
        // Platform business, not any tenant's: admins only.
        audience: 'platform',
      }),
    );

    return ok(mapSubscription(updated));
  });
}
