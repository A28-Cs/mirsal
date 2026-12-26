// VIORA — Company units view + reassignment API (admin)
//   GET  /api/companies/[id]/units            -> units under this company
//   POST /api/companies/[id]/units  (reassign) -> move a unit to a property of
//                                                 THIS company
//
// Units do not carry their own companyId — they inherit it from their parent
// property (Property.companyId). "Reassigning a unit to a different operating
// company" therefore means moving the unit under a destination property that
// belongs to the target company. This route performs that move as an atomic,
// integrity-preserving transaction:
//   1. re-parent the unit           (Unit.propertyId -> destination)
//   2. re-tag the unit's open tasks  (Task.companyId + propertyId follow it)
//   3. re-tag the unit's documents   (UnitDocument.companyId cache)
//   4. keep both properties' totalUnits counters correct
//
// Admin-only (platform control surface).

import { prisma } from '@/lib/prisma';
import { mapUnit } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const units = await prisma.unit.findMany({
      where: { property: { companyId: id } },
      orderBy: [{ property: { name: 'asc' } }, { unitNumber: 'asc' }],
      include: { property: { select: { id: true, name: true, nameAr: true } } },
    });

    return ok(
      units.map((u) => ({
        ...mapUnit(u),
        propertyName: u.property?.nameAr || u.property?.name || '',
      })),
    );
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const body = await parseBody<{ unitId?: string; targetPropertyId?: string }>(
      req,
    );
    if (!body?.unitId) return fail('missing_unit_id');
    if (!body?.targetPropertyId) return fail('missing_target_property');

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const unit = await prisma.unit.findUnique({
      where: { id: body.unitId },
      include: { property: { select: { id: true, companyId: true } } },
    });
    if (!unit) return fail('unit_not_found', 404);

    const target = await prisma.property.findUnique({
      where: { id: body.targetPropertyId },
    });
    if (!target) return fail('target_property_not_found', 404);

    // Integrity guard: the destination property MUST belong to this company,
    // otherwise the move would silently place the unit under another tenant.
    if (target.companyId !== id) return fail('target_not_in_company', 409);

    // No-op guard: already under the destination property.
    if (unit.propertyId === target.id) return fail('already_assigned', 409);

    const sourcePropertyId = unit.propertyId;

    const [moved] = await prisma.$transaction([
      // 1. Re-parent the unit.
      prisma.unit.update({
        where: { id: unit.id },
        data: { propertyId: target.id },
      }),
      // 2. Re-tag the unit's tasks so operator-scoped views follow the move.
      //    (companyId = owning operator; propertyId kept in sync.)
      prisma.task.updateMany({
        where: { unitId: unit.id },
        data: { companyId: id, propertyId: target.id },
      }),
      // 3. Re-tag unit documents' cached tenant key.
      prisma.unitDocument.updateMany({
        where: { unitId: unit.id },
        data: { companyId: id },
      }),
      // 4. Keep bookings' cached propertyId consistent with the new parent.
      prisma.booking.updateMany({
        where: { unitId: unit.id },
        data: { propertyId: target.id },
      }),
      // 5. Maintain both properties' totalUnits counters.
      prisma.property.update({
        where: { id: sourcePropertyId },
        data: { totalUnits: { decrement: 1 } },
      }),
      prisma.property.update({
        where: { id: target.id },
        data: { totalUnits: { increment: 1 } },
      }),
    ]);

    return ok(mapUnit(moved));
  });
}
