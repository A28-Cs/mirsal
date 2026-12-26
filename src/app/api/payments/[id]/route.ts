// VIORA — single payment API
//   GET /api/payments/[id]  -> one payment, refreshing status from the provider
//
// On a status transition to 'paid', records a revenue transaction (idempotent)
// and a notification.

import { prisma } from '@/lib/prisma';
import { mapPayment } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { refreshPaymentStatus } from '@/lib/payments/status';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const payment = await prisma.payment.findUnique({
      where: { id },
      include: { booking: { select: { property: { select: { companyId: true, ownerId: true } } } } },
    });
    if (!payment) return fail('not_found', 404);

    if (!scope.isAdmin) {
      // A payment ties to a tenant either directly (subscription payments) or
      // through its booking's property (guest payments) — never both.
      const companyId = payment.companyId ?? payment.booking?.property.companyId ?? null;
      const ownerId = payment.booking?.property.ownerId ?? null;

      // An owner reaches a guest payment through the property they OWN, not
      // through its operating company: scope.companyId for an owner is their
      // own billing shell (see lib/auth/scope.ts), so comparing it against the
      // operator's companyId used to 403 every owner on every payment of
      // theirs — even though the list route already scopes them by ownerId.
      const allowed =
        scope.role === 'owner'
          ? ownerId === scope.userId || (!!payment.companyId && payment.companyId === scope.companyId)
          : !!scope.companyId && companyId === scope.companyId;
      if (!allowed) return fail('forbidden', 403);
    }

    // Re-poll the provider (and settle on a fresh transition to 'paid') when
    // not yet terminal — auth/tenant check above always runs first.
    const refreshed = await refreshPaymentStatus(payment);
    return ok(mapPayment(refreshed));
  });
}
