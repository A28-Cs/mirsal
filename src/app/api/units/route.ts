// VIORA — Units collection API
//   GET  /api/units                 -> list all units (with channel links)
//   GET  /api/units?propertyId=...  -> units for one property
//   POST /api/units                 -> create a unit (and bump property.totalUnits)

import { prisma } from '@/lib/prisma';
import { mapUnit } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, unitWhere, mergeWhere } from '@/lib/auth/scope';
import type { Unit } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const url = new URL(req.url);
    const propertyId = url.searchParams.get('propertyId') ?? undefined;
    // Units are visible only when their parent property belongs to the tenant —
    // or, for a cleaning/maintenance crew, when one of their tasks points at it.
    const where = mergeWhere(
      propertyId ? { propertyId } : undefined,
      unitWhere(scope),
    );
    const rows = await prisma.unit.findMany({
      where,
      include: {
        channelLinks: true,
        // Needed to attach owner name/phone + operating-company name to each
        // row (see mapUnit's `extra` param) — cleaning/maintenance supervisors
        // have no other way to reach this (their /api/users view is narrowed
        // to just their own crew) but still need to know who to contact about
        // a unit their tasks touched.
        property: { select: { companyId: true, owner: { select: { name: true, phone: true } } } },
      },
      orderBy: { unitNumber: 'asc' },
    });
    const companyIds = Array.from(
      new Set(rows.map((r) => r.property.companyId).filter((id): id is string => !!id)),
    );
    const companies = companyIds.length
      ? await prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } })
      : [];
    const companyNameById = new Map(companies.map((c) => [c.id, c.name]));
    return ok(
      rows.map((r) =>
        mapUnit(r, {
          ownerName: r.property.owner.name,
          ownerPhone: r.property.owner.phone,
          companyName: r.property.companyId ? companyNameById.get(r.property.companyId) : undefined,
        }),
      ),
    );
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const body = await parseBody<Partial<Unit>>(req);
    if (!body?.propertyId || !body?.unitNumber) return fail('missing_fields');

    // Tenant guard: a non-admin may only add units to a property their own
    // company owns. Admins may add to any property. An owner's companyId
    // points at their own billing shell (unrelated to the operating company
    // that manages their properties — see scope.ts), so owners are checked
    // against Property.ownerId instead, mirroring propertyWhere()/the
    // POST /api/properties owner branch. When the property is
    // `ownerSelfRegistered`, adding units is owner+admin-exclusive — the
    // operator can see the property but not grow its unit count (mirrors
    // assertCanManage() in api/units/[id]/route.ts).
    if (scope && !scope.isAdmin) {
      const parent = await prisma.property.findUnique({
        where: { id: body.propertyId },
        select: {
          companyId: true,
          ownerId: true,
          ownerSelfRegistered: true,
        },
      });
      if (!parent) return fail('property_not_found', 404);
      const allowed =
        scope.role === 'owner'
          ? parent.ownerId === scope.userId
          : !parent.ownerSelfRegistered && !!scope.companyId && parent.companyId === scope.companyId;
      if (!allowed) return fail('forbidden', 403);
    }

    // Create the unit and keep the property's totalUnits counter in sync.
    const created = await prisma.$transaction(async (tx) => {
      const unit = await tx.unit.create({
        data: {
          ...(body.id ? { id: body.id } : {}),
          propertyId: body.propertyId!,
          unitNumber: body.unitNumber!,
          floor: body.floor ?? 0,
          bedrooms: body.bedrooms ?? 0,
          bathrooms: body.bathrooms ?? 0,
          status: body.status ?? 'available',
          smartLockId: body.smartLockId ?? null,
          pricePerNight: body.pricePerNight ?? 0,
          images: body.images ?? [],
          ...(body.accessInstructions ? { accessInstructions: body.accessInstructions } : {}),
          ...(body.defaultCheckIn ? { defaultCheckIn: body.defaultCheckIn } : {}),
          ...(body.defaultCheckOut ? { defaultCheckOut: body.defaultCheckOut } : {}),
        },
        include: { channelLinks: true },
      });
      await tx.property.update({
        where: { id: body.propertyId! },
        data: { totalUnits: { increment: 1 } },
      });
      return unit;
    });

    return ok(mapUnit(created), { status: 201 });
  });
}
