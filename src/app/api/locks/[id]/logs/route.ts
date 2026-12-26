// VIORA — Lock access history
//   GET /api/locks/:id/logs            -> recent access events for one lock
//   GET /api/locks/:id/logs?limit=50   -> cap the number returned (default 100)

import { prisma } from '@/lib/prisma';
import { mapAccessLog } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope, mergeWhere, smartLockWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const url = new URL(req.url);
    const rawLimit = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;

    const lock = await prisma.smartLock.findFirst({
      where: mergeWhere({ id }, smartLockWhere(scope)),
    });
    if (!lock) return fail('not_found', 404);

    const rows = await prisma.accessLog.findMany({
      where: { lockId: id },
      orderBy: { at: 'desc' },
      take: limit,
    });
    return ok(rows.map(mapAccessLog));
  });
}
