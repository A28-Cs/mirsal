// VIORA — Single smart lock API
//   GET    /api/locks/:id   -> one lock (with codes), refreshing battery/status
//   PATCH  /api/locks/:id   -> rename / update lock metadata
//   DELETE /api/locks/:id   -> remove the lock (frees its unit for a new one)

import { prisma } from '@/lib/prisma';
import { mapSmartLock } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { resolveLockProvider } from '@/lib/locks/provider';
import { refreshLockLiveStatus } from '@/lib/locks/refresh';
import { getRequestScope, mergeWhere, smartLockWhere } from '@/lib/auth/scope';
import type { SmartLock } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const lock = await prisma.smartLock.findFirst({
      where: mergeWhere({ id }, smartLockWhere(scope)),
      include: { accessCodes: { orderBy: { createdAt: 'desc' } } },
    });
    if (!lock) return fail('not_found', 404);

    // Refresh live status/battery from the provider (mock returns stable values).
    const provider = await resolveLockProvider();
    const updated = await refreshLockLiveStatus(lock, provider);

    return ok(mapSmartLock(updated));
  });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const body = await parseBody<Partial<SmartLock>>(req);
    if (!body) return fail('invalid_body');

    const current = await prisma.smartLock.findFirst({
      where: mergeWhere({ id }, smartLockWhere(scope)),
    });
    if (!current) return fail('not_found', 404);

    const updated = await prisma.smartLock.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.provider !== undefined ? { provider: body.provider } : {}),
        ...(body.externalId !== undefined ? { externalId: body.externalId } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.battery !== undefined ? { battery: body.battery } : {}),
      },
      include: { accessCodes: { orderBy: { createdAt: 'desc' } } },
    });
    return ok(mapSmartLock(updated));
  });
}

/**
 * Remove a lock entirely — the only way to replace a misconfigured one
 * (wrong/missing TTLock lockId, wrong provider, ...) since a unit may only
 * ever hold one lock at a time (unitId is @unique on SmartLock). Deleting
 * frees the unit up in the "add lock" flow so a corrected one can be added
 * in its place.
 */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const lock = await prisma.smartLock.findFirst({
      where: mergeWhere({ id }, smartLockWhere(scope)),
      include: {
        accessCodes: { where: { status: { in: ['active', 'scheduled'] } } },
      },
    });
    if (!lock) return fail('not_found', 404);

    // Best-effort: revoke any still-active codes on the real device before
    // removing the lock from VIORA. Deliberately never lets a revoke failure
    // block the deletion — the single most common reason to delete a lock is
    // exactly that it has no working vendor link (ttlock_missing_lockId), in
    // which case revoking was never going to succeed anyway, and the whole
    // point of this endpoint is to let that broken lock be removed.
    if (lock.accessCodes.length > 0) {
      const provider = await resolveLockProvider();
      await Promise.all(
        lock.accessCodes.map((c) =>
          provider.revokeCode(c.externalCodeId ?? undefined, c.code).catch((err) => {
            console.warn(`[locks] best-effort revoke failed for code ${c.id} on lock delete:`, err);
          }),
        ),
      );
    }

    // Cascades to accessCodes + logs (schema: onDelete: Cascade on both).
    await prisma.smartLock.delete({ where: { id } });

    return ok({ deleted: true });
  });
}
