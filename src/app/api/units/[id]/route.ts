// VIORA — Single unit API
//   PATCH  /api/units/:id   -> update fields (status, config, images, ...)
//   DELETE /api/units/:id   -> delete (and decrement property.totalUnits)

import { prisma } from '@/lib/prisma';
import { mapUnit } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { enqueueRateSync } from '@/lib/channel-manager/channex-sync';
import type { Unit } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

// Guard the image gallery against unbounded payloads. Data-URLs inflate ~33%.
const MAX_IMAGES = 12;
const MAX_IMAGES_TOTAL_LEN = 24_000_000;
// "HH:mm" 24-hour clock.
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

type ManageResult =
  | { ok: false; error: string; status: number }
  | {
      ok: true;
      scope: NonNullable<Awaited<ReturnType<typeof getRequestScope>>>;
      unit: { propertyId: string; companyId: string | null };
    };

/**
 * Confirm the caller may mutate this unit. A unit inherits its tenant from its
 * parent property: admins touch anything; company users are limited to their
 * own company's units, AND further blocked when the parent property is
 * `ownerSelfRegistered` (the owner registered it themselves and picked the
 * operator, so unit-level control — adding/editing units — stays owner+admin
 * exclusive; the operator can still see the unit via companyId scope, just
 * not mutate it — mirrors assertCanManage() in api/properties/[id]/route.ts);
 * an owner is limited to units on properties they personally own (their
 * companyId is an unrelated billing shell — see scope.ts — so ownerId is
 * checked instead, mirroring the POST /api/units owner branch); executors
 * (cleaning/maintenance crews) never manage the unit catalogue.
 */
async function assertCanManage(id: string): Promise<ManageResult> {
  const scope = await getRequestScope();
  if (!scope) return { ok: false, error: 'unauthorized', status: 401 };
  const unit = await prisma.unit.findUnique({
    where: { id },
    select: {
      propertyId: true,
      property: {
        select: {
          companyId: true,
          ownerId: true,
          ownerSelfRegistered: true,
        },
      },
    },
  });
  if (!unit) return { ok: false, error: 'not_found', status: 404 };
  const companyId = unit.property.companyId;
  if (scope.isAdmin) return { ok: true, scope, unit: { propertyId: unit.propertyId, companyId } };
  if (scope.isExecutor) return { ok: false, error: 'forbidden', status: 403 };
  const allowed =
    scope.role === 'owner'
      ? unit.property.ownerId === scope.userId
      : !unit.property.ownerSelfRegistered && !!scope.companyId && companyId === scope.companyId;
  if (!allowed) return { ok: false, error: 'forbidden', status: 403 };
  return { ok: true, scope, unit: { propertyId: unit.propertyId, companyId } };
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const guard = await assertCanManage(id);
    if (!guard.ok) return fail(guard.error, guard.status);

    const body = await parseBody<Partial<Unit>>(req);
    if (!body) return fail('invalid_body');

    // Validate the image gallery when provided.
    if (body.images !== undefined) {
      if (!Array.isArray(body.images)) return fail('invalid_images');
      if (body.images.length > MAX_IMAGES) return fail('too_many_images');
      const total = body.images.reduce((n, s) => n + (s?.length ?? 0), 0);
      if (total > MAX_IMAGES_TOTAL_LEN) return fail('images_too_large');
    }
    // Validate check-in/out times when provided.
    if (body.defaultCheckIn !== undefined && body.defaultCheckIn !== '' && !TIME_RE.test(body.defaultCheckIn)) {
      return fail('invalid_check_in');
    }
    if (body.defaultCheckOut !== undefined && body.defaultCheckOut !== '' && !TIME_RE.test(body.defaultCheckOut)) {
      return fail('invalid_check_out');
    }

    const updated = await prisma.unit.update({
      where: { id },
      data: {
        ...(body.unitNumber !== undefined ? { unitNumber: body.unitNumber } : {}),
        ...(body.floor !== undefined ? { floor: body.floor } : {}),
        ...(body.bedrooms !== undefined ? { bedrooms: body.bedrooms } : {}),
        ...(body.bathrooms !== undefined ? { bathrooms: body.bathrooms } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.smartLockId !== undefined ? { smartLockId: body.smartLockId } : {}),
        ...(body.pricePerNight !== undefined ? { pricePerNight: body.pricePerNight } : {}),
        ...(body.images !== undefined ? { images: body.images } : {}),
        ...(body.accessInstructions !== undefined
          ? { accessInstructions: body.accessInstructions || null }
          : {}),
        ...(body.defaultCheckIn ? { defaultCheckIn: body.defaultCheckIn } : {}),
        ...(body.defaultCheckOut ? { defaultCheckOut: body.defaultCheckOut } : {}),
      },
      include: { channelLinks: true },
    });

    // Real Channex ARI sync: a price change is a domain event, not a poll.
    if (body.pricePerNight !== undefined) {
      await enqueueRateSync(id).catch(() => undefined);
    }

    return ok(mapUnit(updated));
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

    await prisma.$transaction(async (tx) => {
      const unit = await tx.unit.findUnique({ where: { id }, select: { propertyId: true } });
      // Unit documents cascade-delete via the schema relation.
      await tx.unit.delete({ where: { id } });
      if (unit) {
        await tx.property.update({
          where: { id: unit.propertyId },
          data: { totalUnits: { decrement: 1 } },
        });
      }
    });
    return ok({ id });
  });
}
