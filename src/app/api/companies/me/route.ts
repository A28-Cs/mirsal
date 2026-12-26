// VIORA — the caller's own company, minimal shape
//   GET /api/companies/me
//
// Every authenticated role (not just owner/operator, the only roles allowed
// to read the full `companies/[id]` row) needs to know its own company's
// trial/suspension state to decide what the dashboard shell renders (see
// (dashboard)/layout.tsx + TrialExpiredScreen). Returns only the fields a
// dashboard shell needs — never the full row (billing refs, adminNote, …)
// that a cleaning worker has no business seeing.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.companyId) return ok(null);

    const company = await prisma.company.findUnique({
      where: { id: scope.companyId },
      select: {
        id: true,
        name: true,
        type: true,
        status: true,
        trialEndsAt: true,
        suspensionReason: true,
      },
    });
    if (!company) return ok(null);

    return ok({
      id: company.id,
      name: company.name,
      type: company.type,
      status: company.status,
      trialEndsAt: company.trialEndsAt ? company.trialEndsAt.toISOString() : null,
      suspensionReason: company.suspensionReason,
    });
  });
}
