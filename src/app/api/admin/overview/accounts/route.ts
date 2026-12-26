// VIORA — per-account revenue breakdown (admin only)
//   GET /api/admin/overview/accounts
//
// Companion to GET /api/admin/overview: that route reports platform-wide
// aggregate KPIs; this one lists every billable account (every Company —
// operator/cleaning/maintenance tenants AND individual owners' billing
// shells, see Company.type 'owner') with its subscription window and total
// revenue collected, for the admin's account-by-account financial drill-down.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const companies = await prisma.company.findMany({
      include: {
        plan: { select: { name: true, priceMinor: true, period: true } },
        subscription: { select: { status: true, currentPeriodStart: true, currentPeriodEnd: true } },
        payments: {
          where: { type: 'subscription', status: 'paid' },
          select: { amount: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const accounts = companies.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      status: c.status,
      contactName: c.contactName,
      contactEmail: c.contactEmail,
      contactPhone: c.contactPhone,
      planName: c.plan?.name ?? null,
      signupDate: c.createdAt.toISOString(),
      activatedAt: c.activatedAt?.toISOString() ?? null,
      subscriptionStatus: c.subscription?.status ?? null,
      subscriptionStart: c.subscription?.currentPeriodStart?.toISOString() ?? null,
      subscriptionEnd: c.subscription?.currentPeriodEnd?.toISOString() ?? null,
      totalRevenueMinor: c.payments.reduce((sum, p) => sum + p.amount, 0),
    }));

    return ok(accounts);
  });
}
