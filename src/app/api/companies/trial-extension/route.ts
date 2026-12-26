// VIORA — request a 30-day trial extension for the caller's own company
//   POST /api/companies/trial-extension
//
// Self-serve, but NOT self-approving: unlike starting the trial itself, this
// always requires admin review (see the onboarding page's "طلبات تجديد
// التجربة" section + PATCH /api/trial-extension-requests/[id]). Only reachable
// while the caller's own company is suspended specifically for a lapsed
// no-card trial — a company suspended for any other reason (payment failure,
// admin action) must resolve that through its normal channel instead.

import { prisma } from '@/lib/prisma';
import { mapTrialExtensionRequest } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { createNotification, safeNotify } from '@/lib/notifications/create';

export const dynamic = 'force-dynamic';

export async function POST() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope?.companyId) return fail('forbidden', 403);

    const company = await prisma.company.findUnique({ where: { id: scope.companyId } });
    if (!company) return fail('company_not_found', 404);
    if (company.status !== 'suspended' || company.suspensionReason !== 'trial_expired') {
      return fail('not_eligible', 409);
    }

    const existing = await prisma.trialExtensionRequest.findFirst({
      where: { companyId: company.id, status: 'pending' },
    });
    if (existing) return fail('request_already_pending', 409);

    const created = await prisma.trialExtensionRequest.create({
      data: { companyId: company.id, requestedById: scope.userId },
      include: { company: true, requestedBy: true },
    });

    await safeNotify(() =>
      createNotification({
        type: 'trial_extension_requested',
        title: 'Trial extension requested',
        titleAr: 'طلب تمديد تجربة',
        message: `"${company.name}" requested a 30-day trial extension.`,
        messageAr: `طلبت "${company.name}" تمديد الفترة التجريبية 30 يوماً.`,
        actionUrl: '/onboarding',
        // Platform business, not any tenant's: admins only.
        audience: 'platform',
      }),
    );

    return ok(mapTrialExtensionRequest(created), { status: 201 });
  });
}
