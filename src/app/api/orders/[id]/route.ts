// VIORA — respond to / manage a single Store order request
//   PATCH /api/orders/:id
//     { action: 'confirm' | 'reject' | 'fulfill' | 'cancel', note? }
//
// confirm/reject: admin only, only while pending.
// fulfill:        admin only, only while confirmed.
// cancel:         the requester (or admin), only while pending.
// Every admin-driven transition notifies the requester personally.

import { prisma } from '@/lib/prisma';
import { mapOrder } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  safeNotify,
  createNotification,
  orderStatusChangedNotification,
} from '@/lib/notifications/create';
import type { OrderStatus } from '@/types';

export const dynamic = 'force-dynamic';

type Action = 'confirm' | 'reject' | 'fulfill' | 'cancel';
const ACTIONS: Action[] = ['confirm', 'reject', 'fulfill', 'cancel'];
const NEXT_STATUS: Record<Action, OrderStatus> = {
  confirm: 'confirmed',
  reject: 'rejected',
  fulfill: 'fulfilled',
  cancel: 'cancelled',
};

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) return fail('not_found', 404);

    const body = await parseBody<{ action?: Action; note?: string }>(req);
    const action = body?.action;
    if (!action || !ACTIONS.includes(action)) return fail('invalid_action');

    const isRequester = order.requestedById === scope.userId;
    if ((action === 'confirm' || action === 'reject' || action === 'fulfill') && !scope.isAdmin) {
      return fail('forbidden', 403);
    }
    if (action === 'cancel' && !(scope.isAdmin || isRequester)) return fail('forbidden', 403);
    if ((action === 'confirm' || action === 'reject' || action === 'cancel') && order.status !== 'pending') {
      return fail('already_reviewed', 409);
    }
    if (action === 'fulfill' && order.status !== 'confirmed') return fail('not_confirmed', 409);

    const newStatus = NEXT_STATUS[action];
    const updated = await prisma.order.update({
      where: { id },
      data: {
        status: newStatus,
        respondedById: scope.userId,
        respondedAt: new Date(),
        note: body?.note ?? order.note,
      },
      include: {
        items: true,
        requestedBy: { select: { name: true } },
        respondedBy: { select: { name: true } },
      },
    });

    // Only an admin-driven status change is worth alerting the requester
    // about — self-cancellation is the requester's own action.
    if (scope.isAdmin) {
      await safeNotify(() =>
        createNotification(
          orderStatusChangedNotification({ status: newStatus as Exclude<OrderStatus, 'pending'>, audience: 'user', userId: order.requestedById }),
        ),
      );
    }

    return ok(mapOrder(updated));
  });
}
