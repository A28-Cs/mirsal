// VIORA — Company staff management API (admin)
//   GET  /api/companies/[id]/staff  -> team members belonging to the company
//   POST /api/companies/[id]/staff  -> add a staff member scoped to the company
//
// This is a company-scoped slice of the user directory: it only ever reads and
// writes users whose companyId matches the target company, so it is separate
// from the general /users management surface. The role menu offered per company
// is derived from the company TYPE:
//   operator    -> operator + supervisors/workers (both trades)
//   cleaning     -> cleaning_supervisor / cleaning_worker
//   maintenance  -> maintenance_supervisor / maintenance_worker
//
// Admin-only. Newly created staff are force-scoped to this company's id so a
// crafted body can never attach them elsewhere.

import { prisma } from '@/lib/prisma';
import { mapUser } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { CompanyType, User, UserRole } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

/** Roles a company of a given type may staff. */
export function rolesForCompanyType(type: CompanyType): UserRole[] {
  switch (type) {
    case 'cleaning':
      return ['cleaning_supervisor', 'cleaning_worker'];
    case 'maintenance':
      return ['maintenance_supervisor', 'maintenance_worker'];
    case 'operator':
    default:
      // `owner` is deliberately absent: owner creation is operator-exclusive
      // and goes through POST /api/users (which stamps managedByCompanyId) —
      // this admin staff surface must not be a second door that creates
      // link-less owner accounts. See lib/auth/assignable-roles.ts.
      return [
        'operator',
        'cleaning_supervisor',
        'cleaning_worker',
        'maintenance_supervisor',
        'maintenance_worker',
      ];
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const staff = await prisma.user.findMany({
      where: { companyId: id },
      orderBy: { createdAt: 'desc' },
    });

    return ok({
      staff: staff.map((u) => mapUser(u)),
      allowedRoles: rolesForCompanyType(company.type as CompanyType),
    });
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const body = await parseBody<Partial<User>>(req);
    if (!body?.name?.trim()) return fail('missing_name');
    if (!body?.email?.trim() || !EMAIL_RE.test(body.email)) {
      return fail('invalid_email');
    }
    if (!body?.role) return fail('missing_role');

    const allowed = rolesForCompanyType(company.type as CompanyType);
    if (!allowed.includes(body.role as UserRole)) {
      return fail('role_not_allowed_for_type', 400);
    }

    const normalizedEmail = body.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) return fail('email_exists', 409);

    // Force-scope the new staff member to THIS company.
    const created = await prisma.user.create({
      data: {
        name: body.name.trim(),
        email: normalizedEmail,
        phone: normalizePhoneForStorage(body.phone ?? ''),
        role: body.role as UserRole,
        avatar: body.avatar ?? null,
        companyId: id,
        isActive: body.isActive ?? true,
      },
    });

    return ok(mapUser(created), { status: 201 });
  });
}
