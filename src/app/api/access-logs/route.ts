// VIORA — Access logs collection API (for global hydration)
//   GET /api/access-logs            -> recent access events across all locks
//   GET /api/access-logs?limit=200   -> cap the number returned (default 200)

import { prisma } from '@/lib/prisma';
import { mapAccessLog } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope, accessLogWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const rawLimit = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 1000) : 200;
    const rows = await prisma.accessLog.findMany({
      where: accessLogWhere(scope),
      orderBy: { at: 'desc' },
      take: limit,
    });
    return ok(rows.map(mapAccessLog));
  });
}
