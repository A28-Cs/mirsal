// VIORA — Single support ticket API
//   PATCH /api/support/[id]  -> { action: 'reply', text }  add a reply
//                             -> { action: 'resolve' }      mark resolved
//
// Authorization: a normal user may only touch their OWN ticket. An admin
// (support team) may act on any ticket and their replies are recorded as
// staff replies.

import { prisma } from '@/lib/prisma';
import { mapSupportTicket } from '@/lib/data/mappers';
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
    const { id } = await params;

    const ticket = await prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) return fail('ticket_not_found', 404);

    // Per-user isolation: only the owner or an admin may act on a ticket.
    if (!scope.isAdmin && ticket.userId !== scope.userId) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<{ action?: string; text?: string }>(req);
    const action = body?.action;

    if (action === 'reply') {
      const text = body?.text?.trim();
      if (!text) return fail('missing_text');

      const isStaff = scope.isAdmin;
      const author = await prisma.user.findUnique({
        where: { id: scope.userId },
        select: { name: true },
      });
      const authorName = isStaff ? 'فريق الدعم' : author?.name ?? 'مستخدم';

      // A staff reply moves the ticket to "pending"; a user replying on a
      // resolved ticket re-opens it to "pending" so support knows they're back.
      const nextStatus = isStaff
        ? 'pending'
        : ticket.status === 'resolved'
          ? 'pending'
          : ticket.status;

      const updated = await prisma.supportTicket.update({
        where: { id },
        data: {
          status: nextStatus,
          replies: {
            create: { text, authorId: scope.userId, authorName, isStaff },
          },
        },
        include: { replies: { orderBy: { at: 'asc' } } },
      });
      return ok(mapSupportTicket(updated));
    }

    if (action === 'resolve') {
      const updated = await prisma.supportTicket.update({
        where: { id },
        data: { status: 'resolved' },
        include: { replies: { orderBy: { at: 'asc' } } },
      });
      return ok(mapSupportTicket(updated));
    }

    return fail('unknown_action');
  });
}
