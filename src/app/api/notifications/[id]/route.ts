// VIORA — single notification API
//   PATCH  /api/notifications/[id]   -> mark one read/unread
//   DELETE /api/notifications/[id]   -> remove one

import { prisma } from '@/lib/prisma';
import { mapNotification } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, notificationWhere, mergeWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const body = await parseBody<{ isRead?: boolean }>(req);
    const isRead = body?.isRead ?? true;

    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const existing = await prisma.notification.findFirst({
      where: mergeWhere({ id }, notificationWhere(scope)),
    });
    if (!existing) return fail('notification_not_found', 404);

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead },
    });
    return ok(mapNotification(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const existing = await prisma.notification.findFirst({
      where: mergeWhere({ id }, notificationWhere(scope)),
    });
    if (!existing) return fail('notification_not_found', 404);
    await prisma.notification.delete({ where: { id } });
    return ok({ deleted: true });
  });
}
