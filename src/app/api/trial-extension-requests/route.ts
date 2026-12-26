// VIORA — admin review queue for trial-extension requests
//   GET /api/trial-extension-requests   -> list all, newest first (admin only)
//
// Surfaced on the onboarding page's "طلبات تجديد التجربة" section, alongside
// the existing subscription-request review. Approve/reject is per-row via
// PATCH /api/trial-extension-requests/[id].

import { prisma } from '@/lib/prisma';
import { mapTrialExtensionRequest } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const rows = await prisma.trialExtensionRequest.findMany({
      orderBy: { createdAt: 'desc' },
      include: { company: true, requestedBy: true },
    });
    return ok(rows.map(mapTrialExtensionRequest));
  });
}
