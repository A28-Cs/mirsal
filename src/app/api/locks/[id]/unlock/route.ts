// VIORA — Remote unlock (simulated)
//   POST /api/locks/:id/unlock  -> ask the provider to unlock; append an AccessLog
//
// In dev the mock provider always succeeds. The same call hits real hardware in
// production once a real provider is selected via LOCK_PROVIDER.

import { prisma } from '@/lib/prisma';
import { mapAccessLog } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { resolveLockProvider } from '@/lib/locks/provider';
import { getRequestScope, mergeWhere, smartLockWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    // Opens a physical door — row-scoped so a caller can only ever unlock a
    // lock on a unit inside their own company's properties (admin: no filter).
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;

    const lock = await prisma.smartLock.findFirst({
      where: mergeWhere({ id }, smartLockWhere(scope)),
    });
    if (!lock) return fail('not_found', 404);

    const provider = await resolveLockProvider();
    const result = await provider.unlock(lock.externalId ?? undefined);

    // actorName MUST come from the authenticated session, never the request
    // body — otherwise the physical-access audit trail is forgeable.
    const actor = await prisma.user.findUnique({
      where: { id: scope.userId },
      select: { name: true },
    });

    const log = await prisma.accessLog.create({
      data: {
        lockId: id,
        event: result.ok ? 'unlock' : 'failed',
        actorName: actor?.name ?? null,
        note: result.ok ? 'فتح عن بُعد' : 'فشل الفتح عن بُعد',
      },
    });

    if (!result.ok) return fail('unlock_failed', 502);
    return ok({ unlocked: true, log: mapAccessLog(log) });
  });
}
