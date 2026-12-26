// VIORA — Single plan API (admin)
//   PATCH  /api/plans/:id  -> edit fields / toggle visibility / highlight
//   DELETE /api/plans/:id  -> delete (blocked if any company is on this plan)

import { prisma } from '@/lib/prisma';
import { mapPlan } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import type { Plan, PlanAudience, BillingPeriod } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_AUDIENCE: PlanAudience[] = ['operator', 'cleaning', 'maintenance', 'owner', 'all'];
const VALID_PERIOD: BillingPeriod[] = ['monthly', 'yearly'];

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const body = await parseBody<Partial<Plan>>(req);
    if (!body) return fail('invalid_body');

    const current = await prisma.plan.findUnique({ where: { id } });
    if (!current) return fail('not_found', 404);

    if (body.audience && !VALID_AUDIENCE.includes(body.audience)) {
      return fail('invalid_audience');
    }
    if (body.period && !VALID_PERIOD.includes(body.period)) {
      return fail('invalid_period');
    }

    const updated = await prisma.plan.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description ?? null } : {}),
        ...(body.priceMinor !== undefined ? { priceMinor: Number(body.priceMinor) } : {}),
        ...(body.isCustomPrice !== undefined ? { isCustomPrice: body.isCustomPrice } : {}),
        ...(body.currency !== undefined ? { currency: body.currency } : {}),
        ...(body.period !== undefined ? { period: body.period } : {}),
        ...(body.audience !== undefined ? { audience: body.audience } : {}),
        ...(body.features !== undefined ? { features: Array.isArray(body.features) ? body.features : [] } : {}),
        ...(body.maxUnits !== undefined ? { maxUnits: Number(body.maxUnits) } : {}),
        ...(body.maxUsers !== undefined ? { maxUsers: Number(body.maxUsers) } : {}),
        ...(body.highlighted !== undefined ? { highlighted: body.highlighted } : {}),
        ...(body.visible !== undefined ? { visible: body.visible } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: Number(body.sortOrder) } : {}),
      },
    });
    return ok(mapPlan(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const current = await prisma.plan.findUnique({ where: { id } });
    if (!current) return fail('not_found', 404);

    // Protect referential integrity: a plan in use by companies can't be deleted.
    const inUse = await prisma.company.count({ where: { planId: id } });
    if (inUse > 0) return fail('plan_in_use', 409);

    await prisma.plan.delete({ where: { id } });
    return ok({ id });
  });
}
