// VIORA — approve/reject a trial-extension request
//   PATCH /api/trial-extension-requests/[id]   { action: 'approve' | 'reject', adminNote? }
//
// approve: reactivates the company (activateCompany — creates/re-enables the
//          manager account, clears suspensionReason) and pushes trialEndsAt
//          out `daysRequested` days from now.
// reject:  records the review; the company stays suspended.

import { prisma } from '@/lib/prisma';
import { mapTrialExtensionRequest } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { activateCompany } from '@/lib/onboarding/activate';
import { addDays } from '@/lib/subscriptions/billing';
import { createNotification, personalOrPlatform, safeNotify } from '@/lib/notifications/create';

export const dynamic = 'force-dynamic';

type Action = 'approve' | 'reject';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const request = await prisma.trialExtensionRequest.findUnique({
      where: { id },
      include: { company: true },
    });
    if (!request) return fail('not_found', 404);
    if (request.status !== 'pending') return fail('already_reviewed', 409);

    const body = await parseBody<{ action?: Action; adminNote?: string }>(req);
    const action = body?.action;
    if (action !== 'approve' && action !== 'reject') return fail('invalid_action');

    if (action === 'reject') {
      const updated = await prisma.trialExtensionRequest.update({
        where: { id },
        data: {
          status: 'rejected',
          reviewedById: scope.userId,
          reviewedAt: new Date(),
          adminNote: body?.adminNote ?? null,
        },
        include: { company: true, requestedBy: true },
      });
      return ok(mapTrialExtensionRequest(updated));
    }

    // approve
    const activation = await activateCompany(request.companyId);
    if (!activation.ok) return fail(activation.error || 'activate_failed', 400);

    await prisma.company.update({
      where: { id: request.companyId },
      data: { trialEndsAt: addDays(new Date(), request.daysRequested) },
    });

    const updated = await prisma.trialExtensionRequest.update({
      where: { id },
      data: {
        status: 'approved',
        reviewedById: scope.userId,
        reviewedAt: new Date(),
        adminNote: body?.adminNote ?? null,
      },
      include: { company: true, requestedBy: true },
    });

    await safeNotify(() =>
      createNotification({
        type: 'trial_extension_approved',
        ...personalOrPlatform(activation.managerUserId),
        title: 'Trial extended',
        titleAr: 'تم تمديد تجربتك',
        message: `"${request.company.name}"'s trial was extended ${request.daysRequested} days.`,
        messageAr: `تم تمديد الفترة التجريبية لشركة "${request.company.name}" ${request.daysRequested} يوماً.`,
        actionUrl: '/dashboard',
      }),
    );

    return ok(mapTrialExtensionRequest(updated));
  });
}
