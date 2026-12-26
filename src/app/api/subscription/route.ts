// VIORA — the caller's own company subscription
//   GET /api/subscription  -> the current company's subscription (or null)
//
// Company-scoped: resolves the session's companyId and returns only that
// company's subscription. Used by the dashboard Payments page billing card.

import { prisma } from '@/lib/prisma';
import { ok, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { mapSubscription } from '@/lib/data/mappers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return ok(null);
    // Admins aren't a single tenant; the billing card is a company concern.
    if (!scope.companyId) return ok(null);

    const sub = await prisma.subscription.findUnique({
      where: { companyId: scope.companyId },
      include: { plan: true },
    });
    return ok(sub ? mapSubscription(sub) : null);
  });
}
