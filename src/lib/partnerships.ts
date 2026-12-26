// VIORA — Company partnership helpers
//
// Shared logic for the operator<->executor "partnership" gate: before an
// operating company can create/retype a task to 'cleaning' or 'maintenance',
// it must hold at least one APPROVED CompanyPartnership with an executor
// Company (type cleaning|maintenance) of the matching type. See
// CompanyPartnership in prisma/schema.prisma and the routes under
// src/app/api/company-partnerships/ and src/app/api/tasks/.

import { prisma } from '@/lib/prisma';

/** The two executor company types this feature gates. Nothing else applies. */
export type ExecutorType = 'cleaning' | 'maintenance';

export function isExecutorTaskType(type: string): type is ExecutorType {
  return type === 'cleaning' || type === 'maintenance';
}

/**
 * The maximum number of approved-or-pending partnerships an operator company
 * may hold per executor type. Independent caps for cleaning and maintenance.
 */
export const PARTNERSHIP_CAP = 2;

/**
 * Executor Company.ids this operator company currently holds an APPROVED
 * partnership with, for the given type. Empty array => task creation of that
 * type must be fully blocked (see POST /api/tasks and PATCH /api/tasks/:id).
 */
export async function getApprovedExecutorCompanyIds(
  operatorCompanyId: string,
  type: ExecutorType,
): Promise<string[]> {
  const rows = await prisma.companyPartnership.findMany({
    where: { operatorCompanyId, executorType: type, status: 'approved' },
    select: { executorCompanyId: true },
  });
  return rows.map((r) => r.executorCompanyId);
}

/**
 * Count of approved-or-pending partnerships for the (operatorCompanyId,
 * type) pair — what the 2-cap is measured against. Backfilled rows count
 * too (they're `status: 'approved'` like any other), but the backfill
 * script writes directly via Prisma and never goes through this check, so
 * a grandfathered operator can legitimately sit above the cap; this count
 * only gates NEW requests from pushing it any higher.
 */
export async function countActivePartnerships(
  operatorCompanyId: string,
  type: ExecutorType,
): Promise<number> {
  return prisma.companyPartnership.count({
    where: { operatorCompanyId, executorType: type, status: { in: ['pending', 'approved'] } },
  });
}
