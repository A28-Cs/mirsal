// VIORA — public (unauthenticated) payment status check
//   GET /api/payments/[id]/public-status  -> { status }
//
// The guest lands on /pay/success straight from a Tap redirect —
// there is no session at that point, unlike the dashboard's authenticated
// GET /api/payments/[id]. This route exists so the success page can poll for
// webhook confirmation instead of assuming success on arrival. Deliberately
// returns ONLY the status: never amount, guest, or booking details, since the
// payment id is reachable by anyone who has (or guesses) it from the URL.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { refreshPaymentStatus } from '@/lib/payments/status';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const payment = await prisma.payment.findUnique({ where: { id } });
    if (!payment) return fail('not_found', 404);

    // Throttled: this route has no session, so the payment id alone would
    // otherwise let anyone drive one outbound gateway call per request by
    // polling in a loop. The DB row is still read fresh every time, and the
    // webhook settles independently — so /pay/success (5 polls, 2s apart)
    // still converges without hammering Tap.
    const refreshed = await refreshPaymentStatus(payment);
    return ok({ status: refreshed.status });
  });
}
