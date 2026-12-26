// VIORA — Single company staff member API (admin)
//   PATCH  /api/companies/[id]/staff/[userId]  -> toggle active / edit fields
//   DELETE /api/companies/[id]/staff/[userId]  -> detach from the company
//
// Company-scoped: both handlers verify the user actually belongs to the target
// company before mutating, so this surface can never reach into another
// tenant's staff. DELETE is a soft detach (companyId -> null + deactivate)
// rather than a hard user delete, preserving the account's history.

import { prisma } from '@/lib/prisma';
import { mapUser } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { rolesForCompanyType } from '../route';
import type { CompanyType, User, UserRole } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

type ScopedUserResult =
  | { error: string; status: number; user?: undefined }
  | { user: NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>; error?: undefined };

async function loadScopedUser(
  companyId: string,
  userId: string,
): Promise<ScopedUserResult> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { error: 'user_not_found', status: 404 };
  if (user.companyId !== companyId) {
    return { error: 'not_in_company', status: 409 };
  }
  return { user };
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id, userId } = await params;
    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const found = await loadScopedUser(id, userId);
    if (found.error !== undefined) return fail(found.error, found.status);

    const body = await parseBody<Partial<User>>(req);
    if (!body) return fail('invalid_body');

    // Validate role against the company type when it is being changed.
    if (body.role !== undefined) {
      const allowed = rolesForCompanyType(company.type as CompanyType);
      if (!allowed.includes(body.role as UserRole)) {
        return fail('role_not_allowed_for_type', 400);
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.phone !== undefined ? { phone: normalizePhoneForStorage(body.phone) } : {}),
        ...(body.role !== undefined ? { role: body.role as UserRole } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });

    return ok(mapUser(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id, userId } = await params;
    const found = await loadScopedUser(id, userId);
    if (found.error !== undefined) return fail(found.error, found.status);

    // Soft detach: keep the account (and its task history) but remove it from
    // the company and deactivate the login.
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { companyId: null, isActive: false },
    });

    return ok(mapUser(updated));
  });
}
