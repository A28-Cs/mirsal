// VIORA — simulate paying a payment (DEV / mock provider only)
//   POST /api/payments/[id]/simulate  -> mark a payment as paid + settle
//
// Lets the team exercise the full "guest paid" flow (revenue transaction +
// notification) without a real gateway. Refuses to run when a live provider is
// active, so it can never tamper with a real Tap payment.

import { prisma } from '@/lib/prisma';
import { mapPayment } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { isMockPayments } from '@/lib/payments/provider';
import { settlePaidPayment } from '@/lib/payments/settle';
import { isProductionRuntime } from '@/lib/settings/app-settings';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    // Hard gate: this endpoint marks a payment paid WITHOUT any money moving,
    // so it must never run while a real gateway is active. isMockPayments()
    // is now async (it resolves DB settings, not just env) — without the
    // await this would test a Promise object, which is always truthy, and the
    // guard would silently never fire.
    // Belt to the mock gate's braces: a production deployment that has NOT
    // finished configuring payments resolves UnconfiguredPaymentProvider,
    // whose `live` is false — so isMockPayments() alone would return true
    // there and this "mark it paid" endpoint would be open on real data.
    if (isProductionRuntime()) return fail('simulate_disabled_in_production', 403);
    if (!(await isMockPayments())) {
      return fail('simulate_disabled_for_live_provider', 403);
    }
    const { id } = await params;
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    const payment = await prisma.payment.findUnique({
      where: { id },
      include: { booking: { select: { property: { select: { companyId: true } } } } },
    });
    if (!payment) return fail('not_found', 404);

    // Tenant guard: operators may only simulate their own company's payments
    // (admins are unrestricted). Previously this fetched by id with no scoping
    // at all — harmless while it was admin-only, but not once operators can
    // reach it in mock mode.
    if (!scope.isAdmin) {
      const companyId = payment.companyId ?? payment.booking?.property.companyId ?? null;
      if (!scope.companyId || companyId !== scope.companyId) return fail('not_found', 404);
    }
    if (payment.status === 'paid') return ok(mapPayment(payment));

    const updated = await prisma.payment.update({
      where: { id },
      data: { status: 'paid', method: 'mada', paidAt: new Date() },
    });
    await settlePaidPayment(updated.id);
    return ok(mapPayment(updated));
  });
}
