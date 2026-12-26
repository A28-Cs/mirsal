// VIORA — Notifications collection API
//   GET   /api/notifications                 -> list notifications (newest first)
//   GET   /api/notifications?limit=50         -> cap (default 50, max 200)
//   PATCH /api/notifications                  -> mark all read (scoped to caller)
//
// Scoping is derived from the SESSION (getRequestScope), never a client-supplied
// userId, which would be spoofable. How far a notification reaches is decided
// by its `audience` column, NOT by userId being null: 'company' rows reach one
// operating company's staff (and the owner of the property named on the row),
// 'platform' rows reach admins only, and executor crew (workers AND
// cleaning/maintenance supervisors) receive only what is addressed to them
// personally — see notificationWhere().

import { prisma } from '@/lib/prisma';
import { mapNotification } from '@/lib/data/mappers';
import { ok, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, notificationWhere, mergeWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const url = new URL(req.url);
    const limitRaw = Number(url.searchParams.get('limit') ?? '50');
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 50, 1), 200);
    const rows = await prisma.notification.findMany({
      where: notificationWhere(scope),
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return ok(rows.map(mapNotification));
  });
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    // Ignore any client-supplied userId; the caller may only mark THEIR OWN
    // (session-scoped) notifications read.
    await parseBody<{ userId?: string }>(req).catch(() => undefined);
    await prisma.notification.updateMany({
      where: mergeWhere({ isRead: false }, notificationWhere(scope)),
      data: { isRead: true },
    });
    return ok({ updated: true });
  });
}
