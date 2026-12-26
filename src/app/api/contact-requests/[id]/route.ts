// VIORA — mark a contact request as followed up
//   PATCH /api/contact-requests/[id]   { action: 'contacted' }
//
// Admin-only. Sets `contactedAt`/`contactedById` — archived, never deleted
// (admins may need to look back at who was already contacted).

import { prisma } from '@/lib/prisma';
import { mapContactRequest } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.contactRequest.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);

    const body = await parseBody<{ action?: string }>(req);
    if (body?.action !== 'contacted') return fail('unknown_action');

    const updated = await prisma.contactRequest.update({
      where: { id },
      data: { contactedAt: new Date(), contactedById: scope.userId },
    });
    return ok(mapContactRequest(updated));
  });
}
