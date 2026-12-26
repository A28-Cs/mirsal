// VIORA — Single unit document API
//   DELETE /api/units/:id/documents/:docId  -> remove a unit document

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; docId: string }> },
) {
  return handle(async () => {
    const { id, docId } = await params;
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    // Load the document together with its unit's company/owner for a tenant check.
    const doc = await prisma.unitDocument.findUnique({
      where: { id: docId },
      select: {
        id: true,
        unitId: true,
        unit: { select: { property: { select: { companyId: true, ownerId: true, ownerSelfRegistered: true } } } },
      },
    });
    if (!doc || doc.unitId !== id) return fail('not_found', 404);

    const companyId = doc.unit.property.companyId;
    if (!scope.isAdmin) {
      if (scope.isExecutor) return fail('forbidden', 403);
      if (scope.role === 'owner') {
        if (doc.unit.property.ownerId !== scope.userId) return fail('forbidden', 403);
      } else if (
        !scope.companyId ||
        companyId !== scope.companyId ||
        doc.unit.property.ownerSelfRegistered
      ) {
        return fail('forbidden', 403);
      }
    }

    await prisma.unitDocument.delete({ where: { id: docId } });
    return ok({ id: docId });
  });
}
