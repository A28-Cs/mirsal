// VIORA — Single property document API
//   DELETE /api/properties/:id/documents/:docId  -> remove a property document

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

    // Load the document together with its property's company/owner for a tenant check.
    const doc = await prisma.propertyDocument.findUnique({
      where: { id: docId },
      select: {
        id: true,
        propertyId: true,
        property: { select: { companyId: true, ownerId: true, ownerSelfRegistered: true } },
      },
    });
    if (!doc || doc.propertyId !== id) return fail('not_found', 404);

    if (!scope.isAdmin) {
      if (scope.isExecutor) return fail('forbidden', 403);
      if (scope.role === 'owner') {
        if (doc.property.ownerId !== scope.userId) return fail('forbidden', 403);
      } else if (
        !scope.companyId ||
        doc.property.companyId !== scope.companyId ||
        doc.property.ownerSelfRegistered
      ) {
        return fail('forbidden', 403);
      }
    }

    await prisma.propertyDocument.delete({ where: { id: docId } });
    return ok({ id: docId });
  });
}
