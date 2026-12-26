// VIORA — Channel Manager listings
//   GET /api/channel-manager/listings?unitId=... -> publish state of a unit
//   across every platform (draft / pending / published / error).
//
// Session-gated and tenant-scoped: an operator may only read listings for a
// unit inside their own company.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope, relationPropertyWhere, mergeWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (scope.role !== 'admin' && scope.role !== 'operator') return fail('forbidden', 403);

    const url = new URL(req.url);
    const unitId = url.searchParams.get('unitId');
    if (!unitId) return fail('missing_unitId');

    // Verify the unit is within the caller's tenant scope.
    const unit = await prisma.unit.findFirst({
      where: mergeWhere({ id: unitId }, relationPropertyWhere(scope)),
      select: { id: true },
    });
    if (!unit) return fail('unit_not_found', 404);

    const listings = await prisma.channelManagerListing.findMany({
      where: { unitId },
      orderBy: { platform: 'asc' },
    });

    return ok(
      listings.map((l) => ({
        id: l.id,
        platform: l.platform,
        status: l.status,
        externalId: l.externalId,
        externalUrl: l.externalUrl,
        rate: l.rate,
        provider: l.provider,
        lastPushedAt: l.lastPushedAt?.toISOString() ?? null,
        lastPushStatus: l.lastPushStatus,
        lastPushMessage: l.lastPushMessage,
      })),
    );
  });
}
