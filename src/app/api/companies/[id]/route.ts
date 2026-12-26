// VIORA — Single company API (admin onboarding actions)
//   PATCH  /api/companies/[id]   -> run an onboarding action / edit fields
//   DELETE /api/companies/[id]   -> remove a registration (admin)
//
// PATCH body: { action?: 'approve' | 'reject' | 'suspend' | 'reactivate',
//               adminNote?, status?, planId? }
//   - approve  : open the system — creates the manager account + activates the
//                company (works WITH or WITHOUT payment, per admin discretion).
//   - reject   : decline the registration.
//   - suspend  : pause an active company.
//   - reactivate: re-open a suspended company (re-activates the manager).
// Without an action, plain field edits (adminNote, planId, status) are applied.

import { prisma } from '@/lib/prisma';
import { mapCompany } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { activateCompany } from '@/lib/onboarding/activate';
import { getRequestScope } from '@/lib/auth/scope';
import {
  createNotification,
  safeNotify,
} from '@/lib/notifications/create';
import type { Company, CompanyStatus } from '@/types';

export const dynamic = 'force-dynamic';

type Action = 'approve' | 'reject' | 'suspend' | 'reactivate';
const VALID_STATUS: CompanyStatus[] = [
  'pending',
  'awaiting_payment',
  'active',
  'suspended',
  'rejected',
];

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    // Approve/suspend/reject/delete provisions or disables a tenant — admin only.
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const body = await parseBody<Partial<Company> & { action?: Action }>(req);
    if (!body) return fail('invalid_body');

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('not_found', 404);

    const action = body.action;

    // ---- onboarding actions ----
    if (action === 'approve') {
      // Persist any admin note first.
      if (body.adminNote !== undefined) {
        await prisma.company.update({
          where: { id },
          data: { adminNote: body.adminNote ?? null },
        });
      }
      const res = await activateCompany(id);
      if (!res.ok) return fail(res.error || 'activate_failed', 400);

      await safeNotify(() =>
        createNotification({
          type: 'company_paid',
          title: 'Company activated',
          titleAr: 'تم تفعيل الشركة',
          message: `"${company.name}" is now active.`,
          messageAr: `تم فتح النظام لشركة "${company.name}".`,
          actionUrl: '/onboarding',
          // Platform business, not any tenant's: admins only.
          audience: 'platform',
        }),
      );

      const updated = await prisma.company.findUnique({ where: { id } });
      return ok({
        ...mapCompany(updated!),
        managerUserId: res.managerUserId,
        managerCreated: res.managerCreated,
      });
    }

    if (action === 'reject') {
      const updated = await prisma.company.update({
        where: { id },
        data: {
          status: 'rejected',
          adminNote: body.adminNote ?? company.adminNote,
        },
      });
      return ok(mapCompany(updated));
    }

    if (action === 'suspend') {
      const updated = await prisma.company.update({
        where: { id },
        data: { status: 'suspended', suspensionReason: 'admin_action', adminNote: body.adminNote ?? company.adminNote },
      });
      // Deactivate the manager login while suspended.
      await prisma.user.updateMany({
        where: { companyId: id, email: company.contactEmail.toLowerCase() },
        data: { isActive: false },
      });
      return ok(mapCompany(updated));
    }

    if (action === 'reactivate') {
      const res = await activateCompany(id);
      if (!res.ok) return fail(res.error || 'activate_failed', 400);
      const updated = await prisma.company.findUnique({ where: { id } });
      return ok(mapCompany(updated!));
    }

    // ---- plain field edits ----
    if (body.status && !VALID_STATUS.includes(body.status)) {
      return fail('invalid_status');
    }
    const updated = await prisma.company.update({
      where: { id },
      data: {
        ...(body.adminNote !== undefined ? { adminNote: body.adminNote ?? null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.planId !== undefined ? { planId: body.planId ?? null } : {}),
        ...(body.unitLimitOverride !== undefined ? { unitLimitOverride: body.unitLimitOverride ?? null } : {}),
      },
    });
    return ok(mapCompany(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('not_found', 404);

    // Detach any subscription payments (keep the payment records for audit).
    await prisma.payment.updateMany({
      where: { companyId: id },
      data: { companyId: null },
    });
    await prisma.company.delete({ where: { id } });
    return ok({ id });
  });
}
