// VIORA — per-subscription unit cap + overage pricing.
//
// Every plan has a `maxUnits` cap (-1 = unlimited). An account can go over it
// freely — creating properties/units is never blocked — but each unit beyond
// the cap costs an extra flat fee on the next bill (see
// companies/[id]/subscribe, which charges this on every subscribe/renewal).

import { prisma } from '@/lib/prisma';
import type { Company, Plan } from '@prisma/client';

/** 15 SAR, in halalas. */
export const OVERAGE_PER_UNIT_MINOR = 1500;

/** `company.unitLimitOverride` (admin per-account bump) wins over the plan's default cap. -1 = unlimited. */
export function effectiveUnitLimit(
  company: Pick<Company, 'unitLimitOverride'>,
  plan: { maxUnits: number },
): number {
  return company.unitLimitOverride ?? plan.maxUnits;
}

/** Units beyond `limit` (0 when unlimited or under the cap). */
export function computeOverageUnits(unitCount: number, limit: number): number {
  if (limit < 0) return 0;
  return Math.max(0, unitCount - limit);
}

/**
 * Count the units a Company's subscription should be billed against, per its
 * type. Maintenance companies aren't billed by unit count today (no request
 * to do so) and always return 0.
 */
export async function countBilledUnits(company: Company): Promise<number> {
  switch (company.type) {
    case 'operator':
      return prisma.unit.count({ where: { property: { companyId: company.id } } });

    case 'owner': {
      if (!company.ownerUserId) return 0;
      return prisma.unit.count({ where: { property: { ownerId: company.ownerUserId } } });
    }

    case 'cleaning': {
      // "Units they currently serve" = units tied to tasks routed to this
      // company that are still open (not yet completed/approved).
      const rows = await prisma.task.findMany({
        where: { assigneeCompanyId: company.id, status: { in: ['new', 'assigned', 'in_progress'] } },
        select: { unitId: true },
        distinct: ['unitId'],
      });
      return rows.length;
    }

    case 'maintenance':
    default:
      return 0;
  }
}

/**
 * The amount + description to charge a company for one billing period of
 * `plan` — the plan price plus any per-unit overage. Shared by both the first
 * subscribe charge and every later manual renewal charge
 * (companies/[id]/subscribe), so overage is billed consistently from day one
 * instead of only kicking in on renewal.
 */
export async function resolvePlanAmount(
  company: Company,
  plan: Plan,
): Promise<{ amount: number; description: string; overageUnits: number }> {
  const unitCount = await countBilledUnits(company);
  const limit = effectiveUnitLimit(company, plan);
  const overageUnits = computeOverageUnits(unitCount, limit);
  const overageMinor = overageUnits * OVERAGE_PER_UNIT_MINOR;
  const amount = plan.priceMinor + overageMinor;
  const description = overageUnits > 0
    ? `اشتراك ${plan.name} — ${company.name} + ${overageUnits} وحدة إضافية`
    : `اشتراك ${plan.name} — ${company.name}`;
  return { amount, description, overageUnits };
}
