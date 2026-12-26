// VIORA — Company ↔ Property assignment API (admin)
//   GET    /api/companies/[id]/properties  -> { assigned, available }
//   POST   /api/companies/[id]/properties  -> { propertyId } link a property
//   DELETE /api/companies/[id]/properties  -> { propertyId } unlink a property
//
// A property's operating company is stored on Property.companyId. Assigning a
// property to an operating company simply sets that key; units inherit the
// company through their parent property (there is no direct Unit.companyId), so
// linking/unlinking a property moves all of its units + documents in one
// consistent step.
//
// Admin-only: this is a platform-level control surface (the /clients page is
// itself admin-guarded). We re-check server-side so a crafted request can never
// re-parent another tenant's property.

import { prisma } from '@/lib/prisma';
import { mapProperty } from '@/lib/data/mappers';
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

    // Properties currently linked to this company + those free to assign.
    const [assigned, unassigned] = await Promise.all([
      prisma.property.findMany({
        where: { companyId: id },
        orderBy: { createdAt: 'desc' },
        include: { units: { select: { id: true } } },
      }),
      // Available = not linked to ANY company (legacy/global rows admins can
      // adopt) OR linked to a different company (admins may re-parent). We keep
      // the two buckets so the UI can warn before stealing another tenant's.
      prisma.property.findMany({
        where: { NOT: { companyId: id } },
        orderBy: { createdAt: 'desc' },
        include: { units: { select: { id: true } } },
      }),
    ]);

    return ok({
      assigned: assigned.map((p) => ({
        ...mapProperty(p),
        unitCount: p.units.length,
      })),
      available: unassigned.map((p) => ({
        ...mapProperty(p),
        unitCount: p.units.length,
      })),
    });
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
    const body = await parseBody<{ propertyId?: string }>(req);
    if (!body?.propertyId) return fail('missing_property_id');

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);
    const property = await prisma.property.findUnique({
      where: { id: body.propertyId },
    });
    if (!property) return fail('property_not_found', 404);

    // Data-integrity step: re-parent the property AND cascade the cached
    // companyId onto its documents so tenant isolation stays consistent.
    const [updated] = await prisma.$transaction([
      prisma.property.update({
        where: { id: property.id },
        data: { companyId: id },
      }),
      prisma.propertyDocument.updateMany({
        where: { propertyId: property.id },
        data: { companyId: id },
      }),
      prisma.unitDocument.updateMany({
        where: { unit: { propertyId: property.id } },
        data: { companyId: id },
      }),
    ]);

    return ok(mapProperty(updated));
  });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const body = await parseBody<{ propertyId?: string }>(req);
    if (!body?.propertyId) return fail('missing_property_id');

    const property = await prisma.property.findUnique({
      where: { id: body.propertyId },
    });
    if (!property) return fail('property_not_found', 404);
    if (property.companyId !== id) return fail('not_linked', 409);

    // Unlink: detach the property (and cached document keys) back to global.
    const [updated] = await prisma.$transaction([
      prisma.property.update({
        where: { id: property.id },
        data: { companyId: null },
      }),
      prisma.propertyDocument.updateMany({
        where: { propertyId: property.id },
        data: { companyId: null },
      }),
      prisma.unitDocument.updateMany({
        where: { unit: { propertyId: property.id } },
        data: { companyId: null },
      }),
    ]);

    return ok(mapProperty(updated));
  });
}
