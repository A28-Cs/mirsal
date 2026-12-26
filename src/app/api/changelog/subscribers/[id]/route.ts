// VIORA — Changelog subscriber item (admin only)
//   PATCH  /api/changelog/subscribers/:id  { active }  -> enable/disable
//   DELETE /api/changelog/subscribers/:id              -> remove permanently

import { prisma } from '@/lib/prisma';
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
    const body = await parseBody<{ active?: boolean }>(req);
    if (typeof body?.active !== 'boolean') return fail('invalid_body');

    try {
      const sub = await prisma.changelogSubscriber.update({
        where: { id },
        data: { active: body.active },
      });
      return ok(sub);
    } catch {
      return fail('not_found', 404);
    }
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    try {
      await prisma.changelogSubscriber.delete({ where: { id } });
      return ok({ id });
    } catch {
      return fail('not_found', 404);
    }
  });
}
