// VIORA — Owner account item API
//   PATCH /api/owner-accounts/[id]  -> mark a payout row paid / unpaid
//                                      (admin/operator only)

import { prisma } from '@/lib/prisma';
import { mapOwnerAccount } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

function canManage(role: string): boolean {
  return role === 'admin' || role === 'operator';
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.ownerAccount.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);
    if (!scope.isAdmin && existing.companyId !== (scope.companyId ?? null)) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<{ paidOut?: boolean }>(req);
    if (!body || typeof body.paidOut !== 'boolean') return fail('invalid_body');

    const updated = await prisma.ownerAccount.update({
      where: { id },
      data: { paidOut: body.paidOut, paidAt: body.paidOut ? new Date() : null },
    });
    return ok(mapOwnerAccount(updated));
  });
}
