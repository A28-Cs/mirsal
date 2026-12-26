// VIORA — Platform overview API (admin only)
//   GET /api/admin/overview -> platform-level KPIs for the system manager:
//     - companies by type (operator / cleaning / maintenance) and status
//     - subscription revenue: MRR (active paid plans, normalised to monthly)
//       and total collected from settled subscription payments
//     - pending onboarding requests awaiting review
//     - plan distribution across active tenants
//     - platform totals: users, properties & units under management
//
// This view is intentionally NOT tenant-scoped: the admin is the platform
// super-user and sees aggregate numbers across every company. The route is
// guarded so only `admin` may read it.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type {
  PlatformStats,
  CompanyType,
  CompanyStatus,
} from '@/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const [
      companyGroups,
      activeCompanies,
      pendingCompanies,
      awaitingPayment,
      subscriptionPaymentsPaid,
      subPaidThisMonth,
      totalUsers,
      activeUsers,
      totalProperties,
      totalUnits,
      plans,
      openTasks,
      urgentMaintenance,
      openSupportTickets,
      newContactRequests,
      pendingTrialExtensions,
    ] = await Promise.all([
      // Companies broken down by type + status.
      prisma.company.groupBy({
        by: ['type', 'status'],
        _count: { _all: true },
      }),
      // Active tenants with their plan (for MRR + plan distribution).
      prisma.company.findMany({
        where: { status: 'active' },
        select: {
          id: true,
          planId: true,
          plan: { select: { name: true, priceMinor: true, period: true } },
        },
      }),
      prisma.company.count({ where: { status: 'pending' } }),
      prisma.company.count({ where: { status: 'awaiting_payment' } }),
      // All settled subscription payments (lifetime collected).
      prisma.payment.findMany({
        where: { type: 'subscription', status: 'paid' },
        select: { amount: true, paidAt: true, createdAt: true },
      }),
      // Settled subscription payments within the current month.
      prisma.payment.aggregate({
        _sum: { amount: true },
        where: {
          type: 'subscription',
          status: 'paid',
          OR: [
            { paidAt: { gte: monthStart, lt: monthEnd } },
            { paidAt: null, createdAt: { gte: monthStart, lt: monthEnd } },
          ],
        },
      }),
      prisma.user.count(),
      prisma.user.count({ where: { isActive: true } }),
      prisma.property.count(),
      prisma.unit.count(),
      prisma.plan.findMany({
        select: { id: true, name: true, priceMinor: true, period: true },
        orderBy: { sortOrder: 'asc' },
      }),
      // Operations: open (non-terminal) tasks. TaskStatus has no "cancelled"
      // state (see src/types/index.ts) — 'completed'/'approved' are the only
      // terminal statuses.
      prisma.task.count({ where: { status: { notIn: ['completed', 'approved'] } } }),
      // Operations: urgent open maintenance requests.
      prisma.task.count({ where: { type: 'maintenance', priority: 'urgent', status: { notIn: ['completed', 'approved'] } } }),
      // Supervision: open support tickets. SupportStatus has no "in_progress"
      // state — 'pending' is the "being worked on" status (see src/types/index.ts).
      prisma.supportTicket.count({ where: { status: { in: ['open', 'pending'] } } }),
      // Supervision: new contact-request leads (not yet contacted).
      prisma.contactRequest.count({ where: { contactedAt: null } }),
      // Supervision: pending trial-extension requests awaiting admin review.
      prisma.trialExtensionRequest.count({ where: { status: 'pending' } }),
    ]);

    // ---- Companies by type / status ----
    const emptyByStatus = (): Record<CompanyStatus, number> => ({
      pending: 0,
      awaiting_payment: 0,
      active: 0,
      suspended: 0,
      rejected: 0,
    });
    const byType: Record<CompanyType, number> = {
      operator: 0,
      cleaning: 0,
      maintenance: 0,
      owner: 0,
    };
    const byStatus = emptyByStatus();
    let totalCompanies = 0;
    for (const g of companyGroups) {
      const c = g._count._all;
      totalCompanies += c;
      byType[g.type as CompanyType] += c;
      byStatus[g.status as CompanyStatus] += c;
    }

    // ---- Subscription revenue ----
    // MRR: sum of active tenants' plan price, normalised to a monthly figure.
    let mrrMinor = 0;
    const planCounts: Record<string, number> = {};
    for (const co of activeCompanies) {
      if (co.planId) planCounts[co.planId] = (planCounts[co.planId] ?? 0) + 1;
      const p = co.plan;
      if (!p) continue;
      const monthly = p.period === 'yearly' ? Math.round(p.priceMinor / 12) : p.priceMinor;
      mrrMinor += monthly;
    }
    const collectedMinor = subscriptionPaymentsPaid.reduce((s, p) => s + p.amount, 0);
    const collectedThisMonthMinor = subPaidThisMonth._sum.amount ?? 0;

    const planDistribution = plans.map((p) => ({
      id: p.id,
      name: p.name,
      priceMinor: p.priceMinor,
      period: p.period as 'monthly' | 'yearly',
      activeCompanies: planCounts[p.id] ?? 0,
    }));

    const stats: PlatformStats = {
      totalCompanies,
      companiesByType: byType,
      companiesByStatus: byStatus,
      activeCompanies: byStatus.active,
      pendingRequests: pendingCompanies + awaitingPayment,
      pendingReview: pendingCompanies,
      awaitingPayment,
      // Revenue is reported in major units (SAR) for display convenience.
      mrr: Math.round(mrrMinor / 100),
      subscriptionRevenueTotal: Math.round(collectedMinor / 100),
      subscriptionRevenueThisMonth: Math.round(collectedThisMonthMinor / 100),
      totalUsers,
      activeUsers,
      totalProperties,
      totalUnits,
      planDistribution,
      // Department-specific counters.
      openTasks,
      urgentMaintenance,
      openSupportTickets,
      newContactRequests,
      pendingTrialExtensions,
    };

    return ok(stats);
  });
}
