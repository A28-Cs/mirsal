// VIORA — Single property API
//   PATCH  /api/properties/:id   -> update fields (incl. image gallery)
//   DELETE /api/properties/:id   -> delete (cascades to units + documents)

import { prisma } from '@/lib/prisma';
import { mapProperty } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { Property } from '@/types';
import type { RequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

// Guard the image gallery against unbounded payloads. Data-URLs inflate ~33%;
// ~24MB of base64 ≈ ~18MB of source across the whole gallery.
const MAX_IMAGES = 12;
const MAX_IMAGES_TOTAL_LEN = 24_000_000;

type ManageResult =
  | { ok: false; error: string; status: number }
  | {
      ok: true;
      scope: RequestScope;
      prop: {
        companyId: string | null;
        ownerId: string;
        ownerSelfRegistered: boolean;
      };
    };

/**
 * Confirm the caller may mutate this property. Admins may touch anything;
 * an owner may touch only the property(ies) they personally own (their
 * `scope.companyId` is their own unrelated billing shell — see the note in
 * `lib/auth/scope.ts` — so ownership must be checked via `Property.ownerId`,
 * NOT the company match used for operators below); everyone else (the
 * assigned operating company) is limited to their own company's properties
 * AND further blocked when the property is `ownerSelfRegistered` — an owner
 * who registered their own property and picked the operator themselves
 * keeps exclusive control (the operator still SEES it via companyId scope,
 * just can't mutate it); a property the operator/admin registered on the
 * owner's behalf stays fully shared, as before. Executors (cleaning/
 * maintenance crews) never manage the property catalogue.
 */
async function assertCanManage(id: string): Promise<ManageResult> {
  const scope = await getRequestScope();
  if (!scope) return { ok: false, error: 'unauthorized', status: 401 };
  const prop = await prisma.property.findUnique({
    where: { id },
    select: {
      companyId: true,
      ownerId: true,
      ownerSelfRegistered: true,
    },
  });
  if (!prop) return { ok: false, error: 'not_found', status: 404 };
  if (scope.isAdmin) return { ok: true, scope, prop };
  if (scope.isExecutor) return { ok: false, error: 'forbidden', status: 403 };
  if (scope.role === 'owner') {
    if (prop.ownerId !== scope.userId) return { ok: false, error: 'forbidden', status: 403 };
    return { ok: true, scope, prop };
  }
  if (prop.ownerSelfRegistered) return { ok: false, error: 'forbidden', status: 403 };
  if (!scope.companyId || prop.companyId !== scope.companyId) {
    return { ok: false, error: 'forbidden', status: 403 };
  }
  return { ok: true, scope, prop };
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const guard = await assertCanManage(id);
    if (!guard.ok) return fail(guard.error, guard.status);

    const body = await parseBody<Partial<Property>>(req);
    if (!body) return fail('invalid_body');

    // Validate the image gallery when provided.
    if (body.images !== undefined) {
      if (!Array.isArray(body.images)) return fail('invalid_images');
      if (body.images.length > MAX_IMAGES) return fail('too_many_images');
      const total = body.images.reduce((n, s) => n + (s?.length ?? 0), 0);
      if (total > MAX_IMAGES_TOTAL_LEN) return fail('images_too_large');
    }

    const isOwnerCaller = guard.scope.role === 'owner';
    const isAdminCaller = guard.scope.isAdmin;

    // Which operating company manages the property. Admin may set it
    // directly (trusted). An owner may move their own property to another
    // active operating company, validated here and then written straight
    // through. Anyone else (operator, executors) can never move a property
    // to another company via this route — that stays an admin/owner-only
    // decision.
    let ownerCompanyUpdate: { companyId: string; operatorId: string } | null = null;
    if (isOwnerCaller && body.companyId !== undefined) {
      const operatingCompany = await prisma.company.findFirst({
        where: { id: body.companyId, type: 'operator', status: 'active' },
      });
      if (!operatingCompany) return fail('invalid_operating_company', 400);
      // The company is represented on the property by its manager user, so
      // operatorId has to move with companyId — otherwise the property keeps
      // pointing at someone inside the company it just left.
      const operatorUser = await prisma.user.findFirst({
        where: { companyId: operatingCompany.id, role: 'operator' },
      });
      if (!operatorUser) return fail('operator_company_has_no_manager', 400);
      ownerCompanyUpdate = { companyId: operatingCompany.id, operatorId: operatorUser.id };
    }

    const updated = await prisma.property.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.nameAr !== undefined ? { nameAr: body.nameAr } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.city !== undefined ? { city: body.city } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(!isOwnerCaller && body.ownerId !== undefined ? { ownerId: body.ownerId } : {}),
        ...(!isOwnerCaller && body.operatorId !== undefined ? { operatorId: body.operatorId } : {}),
        ...(body.totalUnits !== undefined ? { totalUnits: body.totalUnits } : {}),
        ...(body.images !== undefined ? { images: body.images } : {}),
        ...(isAdminCaller && body.companyId !== undefined ? { companyId: body.companyId } : {}),
        // Owner-initiated move: companyId + operatorId together (validated above).
        ...(ownerCompanyUpdate ?? {}),
      },
    });
    return ok(mapProperty(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const guard = await assertCanManage(id);
    if (!guard.ok) return fail(guard.error, guard.status);
    // Deleting a property is a destructive admin/operator action. Owners
    // gained edit access above (their own property only) but NOT delete —
    // unchanged from before, matching the UI (`canDelete` is admin-only).
    if (guard.scope.isExecutor || guard.scope.role === 'owner') {
      return fail('forbidden', 403);
    }
    // Units + documents cascade-delete via the schema relations.
    await prisma.property.delete({ where: { id } });
    return ok({ id });
  });
}
