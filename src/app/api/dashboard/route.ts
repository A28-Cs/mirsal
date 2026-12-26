// VIORA — Dashboard stats API
//   GET /api/dashboard -> aggregate counts computed live from the database.

import { prisma } from '@/lib/prisma';
import { ok, handle } from '@/lib/data/api-helpers';
import {
  getRequestScope,
  propertyWhere,
  relationPropertyWhere,
  taskWhere,
  mergeWhere,
} from '@/lib/auth/scope';
import { operatorCompaniesForOwner } from '@/lib/auth/owner-membership';
import type { DashboardStats, UnitStatus } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    // Tenant-scoped filters for every aggregation.
    const propWhere = propertyWhere(scope);
    const unitWhere = relationPropertyWhere(scope);
    const bookingWhere = mergeWhere(
      { status: { in: ['confirmed', 'checked_in'] } },
      relationPropertyWhere(scope),
    );
    const taskCountWhere = mergeWhere(
      { status: { in: ['new', 'assigned', 'in_progress'] } },
      taskWhere(scope),
    );
    const txWhere = mergeWhere(
      { date: { gte: monthStart, lt: monthEnd } },
      relationPropertyWhere(scope),
    );

    const [
      totalProperties,
      totalUnits,
      unitStatusGroups,
      activeBookings,
      pendingTasks,
      monthTx,
    ] = await Promise.all([
      prisma.property.count({ where: propWhere }),
      prisma.unit.count({ where: unitWhere }),
      prisma.unit.groupBy({ by: ['status'], _count: { _all: true }, where: unitWhere }),
      prisma.booking.count({ where: bookingWhere }),
      prisma.task.count({ where: taskCountWhere }),
      prisma.transaction.findMany({
        where: txWhere,
        select: { type: true, amount: true },
      }),
    ]);

    const unitsByStatus: Record<UnitStatus, number> = {
      available: 0,
      occupied: 0,
      reserved: 0,
      cleaning: 0,
      maintenance: 0,
    };
    for (const g of unitStatusGroups) {
      unitsByStatus[g.status as UnitStatus] = g._count._all;
    }

    const occupied = unitsByStatus.occupied + unitsByStatus.reserved;
    const occupancyRate = totalUnits > 0 ? Math.round((occupied / totalUnits) * 100) : 0;

    let monthlyRevenue = 0;
    let monthlyExpenses = 0;
    for (const t of monthTx) {
      if (t.type === 'expense') monthlyExpenses += t.amount;
      else monthlyRevenue += t.amount; // revenue + commission count as income
    }

    const stats: DashboardStats = {
      totalProperties,
      totalUnits,
      occupancyRate,
      activeBookings,
      pendingTasks,
      monthlyRevenue,
      monthlyExpenses,
      unitsByStatus,
    };

    // The owner's home is «أنت تابع لشركة التشغيل: X» — resolve which operating
    // company manages them. Attached here rather than to /api/auth/me because
    // that route reads the RAW session, so an admin/operator using "Login As"
    // would see their own identity instead of the owner's; this route is
    // already scope-aware (and already owner-readable, so no new permission
    // entry is needed).
    if (scope?.role === 'owner') {
      stats.operatorCompanies = await operatorCompaniesForOwner(scope.userId);
    }

    // Platform-wide marketing-site visitor counter (fed by the anonymous
    // POST /api/site-visits ping) — admin KPI only, meaningless per-tenant.
    if (scope?.isAdmin) {
      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const [siteVisitors, siteVisitorsToday] = await Promise.all([
        prisma.siteVisitor.count(),
        prisma.siteVisitor.count({ where: { lastSeenAt: { gte: dayStart } } }),
      ]);
      stats.siteVisitors = siteVisitors;
      stats.siteVisitorsToday = siteVisitorsToday;
    }

    return ok(stats);
  });
}
