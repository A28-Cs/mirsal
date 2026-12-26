// VIORA — Single custom task category API
//   DELETE /api/task-categories/:id  -> remove a custom category (admin only)
//
// Deleting a category does NOT touch tasks already tagged with its key; those
// tasks keep their stored type string and simply fall back to a neutral label
// in the UI. Built-in categories are not represented here and cannot be deleted.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.taskCategory.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);

    await prisma.taskCategory.delete({ where: { id } });
    return ok({ id });
  });
}
