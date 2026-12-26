// VIORA — users collection route.
﻿// VIORA — Users collection API
//   GET  /api/users   -> list users visible to the caller (tenant-scoped)
//   POST /api/users   -> create a user the caller is allowed to create
//
// Both endpoints enforce the same authority model used by the UI, server-side,
// so a crafted request can never escalate (e.g. an operator creating an admin)
// or read users from another tenant.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapUser } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  canAssignRole,
  roleRequiresCompany,
  canManageAdminUsers,
  supervisorRoleForWorkerRole,
} from '@/lib/auth/assignable-roles';
import type { User, UserRole, AdminRole } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

// Roles permitted to even open the users collection.
const MANAGER_ROLES: UserRole[] = [
  'admin',
  'operator',
  'cleaning_supervisor',
  'maintenance_supervisor',
];

// Pure predicate factored out of the GET handler so the operator visibility
// rules are unit-testable without a live Prisma connection (see
// tests/unit/users-route-scope.test.ts).
export function isVisibleToOperator(
  // Shape of a raw `prisma.user` row (companyId is DB-nullable), not the
  // mapped `@/types` User (whose companyId is `string | undefined`).
  u: { id: string; role: UserRole; companyId: string | null },
  opts: {
    scopeUserId: string;
    // The operator's own companyId, when known. cleaning/maintenance staff
    // hired DIRECTLY by the operator (via the Users "Add User" form) get this
    // exact companyId — they're the operator's own team, not an external
    // partner, so they must always be visible regardless of task history.
    scopeCompanyId?: string | null;
    partnerOwnerIds: Set<string>;
    engagedOnly: boolean;
    engagedCompanyIds: Set<string>;
  },
): boolean {
  if (u.id === opts.scopeUserId) return true;
  // "العمال": fellow staff accounts of the operator's OWN company are always
  // visible (that's the operator's Workers page). Operators of OTHER
  // companies never are.
  if (u.role === 'operator') return !!opts.scopeCompanyId && u.companyId === opts.scopeCompanyId;
  if (u.role === 'admin') return false;
  if (u.role === 'owner') return opts.partnerOwnerIds.has(u.id);
  if (!opts.engagedOnly) return true; // default: shared platform-wide pool, unchanged
  // cleaning/maintenance supervisor/worker: the operator's OWN team (hired
  // directly under the operator's own company) is always visible — a brand
  // new hire has no task history yet and must not be hidden from their own
  // employer. Only OTHER (external, self-registered) companies need to have
  // actually been routed a task before showing up under scope=engaged.
  if (opts.scopeCompanyId && u.companyId === opts.scopeCompanyId) return true;
  return !!u.companyId && opts.engagedCompanyIds.has(u.companyId);
}

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!MANAGER_ROLES.includes(scope.role)) return fail('forbidden', 403);

    // `?scope=engaged` narrows an operator's cleaning/maintenance rows down
    // to partners it has actually dealt with — used ONLY by the
    // Users management page. The default (no param) response is left exactly
    // as-is because this same endpoint also feeds the task-assignee picker
    // and finance transfer/ledger modals, which need the full platform-wide
    // pool to be able to engage a brand-new partner for the first time.
    const engagedOnly = new URL(req.url).searchParams.get('scope') === 'engaged';

    const rows = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });

    // Admin sees everyone; everyone else gets a tenant-scoped view that mirrors
    // the UI's getVisibleUsers().
    let visible = rows;
    // For an operator, precompute the set of REAL owner-partners (owners of
    // its own properties/staff) — needed to build the filter below.
    //
    // NOTE on cleaning/maintenance companies: unlike owners, they are NOT
    // scoped to "companies this operator has already assigned a task to" BY
    // DEFAULT. Cleaning/maintenance companies self-register independently on
    // the platform (POST /api/companies is public self-signup — see
    // api-permissions.ts) with no operator-linking field anywhere, so there
    // is no relationship to derive before the FIRST task ever exists. Task
    // assignment (AddTaskModal/AddMaintenanceModal) itself reads from this
    // same `users` list — scoping it by prior Task.assigneeCompanyId would
    // make it impossible to ever engage a new cleaning/maintenance company
    // for the first time. They are therefore, by default, a shared,
    // platform-wide pool every operator can see and select from.
    // `?scope=engaged` (Users management page only) instead narrows them to
    // companies this operator has actually routed a task to.
    let partnerOwnerIds = new Set<string>();
    let engagedCompanyIds = new Set<string>();
    if (scope.role === 'operator' && scope.companyId) {
      const [ownedProperties, staffedOwners, engagedTasks] = await Promise.all([
        prisma.property.findMany({
          where: { companyId: scope.companyId },
          select: { ownerId: true },
        }),
        // Owners linked to this operating company directly: either created by
        // it (managedByCompanyId — the operator-exclusive creation flow) or
        // legacy staff-tab rows that were attached via companyId.
        prisma.user.findMany({
          where: {
            role: 'owner',
            OR: [
              { managedByCompanyId: scope.companyId },
              { companyId: scope.companyId },
            ],
          },
          select: { id: true },
        }),
        engagedOnly
          ? prisma.task.findMany({
              where: { companyId: scope.companyId, assigneeCompanyId: { not: null } },
              select: { assigneeCompanyId: true },
              distinct: ['assigneeCompanyId'],
            })
          : Promise.resolve([]),
      ]);
      partnerOwnerIds = new Set([
        ...ownedProperties.map((p) => p.ownerId).filter((id): id is string => !!id),
        ...staffedOwners.map((u) => u.id),
      ]);
      engagedCompanyIds = new Set(
        engagedTasks.map((t) => t.assigneeCompanyId).filter((id): id is string => !!id),
      );
    }

    if (scope.role === 'operator') {
      visible = rows.filter((u) =>
        isVisibleToOperator(u, {
          scopeUserId: scope.userId,
          scopeCompanyId: scope.companyId,
          partnerOwnerIds,
          engagedOnly,
          engagedCompanyIds,
        }),
      );
    } else if (scope.role === 'cleaning_supervisor' || scope.role === 'maintenance_supervisor') {
      // Only the workers registered under THIS supervisor (supervisorId ===
      // them) — never another supervisor's crew, even within the same
      // company (mirrors the client-side getVisibleUsers() in
      // (dashboard)/users/page.tsx and the distribution guard in
      // PATCH /api/tasks/[id]).
      visible = rows.filter((u) => u.id === scope.userId || u.supervisorId === scope.userId);
    }
    // (admin falls through with the full list)

    // Attach display-only company/supervisor names so assignment pickers can
    // show "Company name / manager name" instead of just the manager's
    // personal name (see lib/onboarding/activate.ts — the manager User.name
    // is copied from the company's contact person, not the company itself).
    // Two batched lookups, no N+1.
    const companyIds = Array.from(new Set(visible.map((u) => u.companyId).filter((id): id is string => !!id)));
    const supervisorIds = Array.from(new Set(visible.map((u) => u.supervisorId).filter((id): id is string => !!id)));
    const [companies, supervisors] = await Promise.all([
      companyIds.length
        ? prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      supervisorIds.length
        ? prisma.user.findMany({ where: { id: { in: supervisorIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
    ]);
    const companyNameById = new Map(companies.map((c) => [c.id, c.name]));
    const supervisorNameById = new Map(supervisors.map((s) => [s.id, s.name]));

    return ok(
      visible.map((u) =>
        mapUser(u, {
          companyName: u.companyId ? companyNameById.get(u.companyId) : undefined,
          supervisorName: u.supervisorId ? supervisorNameById.get(u.supervisorId) : undefined,
        }),
      ),
    );
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!MANAGER_ROLES.includes(scope.role)) return fail('forbidden', 403);

    const body = await parseBody<Partial<User> & { adminRole?: AdminRole | null; companyName?: string }>(req);
    if (!body?.name || !body?.email || !body?.role) return fail('missing_fields');

    const targetRole = body.role as UserRole;

    // Authority check: the caller may only create roles below their own.
    if (!canAssignRole(scope.role, targetRole)) {
      return fail('role_not_allowed', 403);
    }

    // Owner creation is OPERATOR-EXCLUSIVE (see assignable-roles.ts). The
    // ASSIGNABLE map above already says so; this explicit guard is defense in
    // depth so a future edit to that map can't silently reopen the door, and
    // it also pins down the company link: without a companyId there is no
    // operating company to attribute the new owner to.
    if (targetRole === 'owner' && !(scope.role === 'operator' && scope.companyId)) {
      return fail('owner_creation_operator_only', 403);
    }

    // Admin-team members cannot create admin users or set an adminRole —
    // minting admins (and deciding their team role) is CEO-only.
    if (targetRole === 'admin' && !canManageAdminUsers(scope.role, scope.adminRole)) {
      return fail('role_not_allowed', 403);
    }

    // Enforce unique email gracefully. Normalize BEFORE the lookup so it
    // matches the same value used on insert below — otherwise a duplicate
    // that only differs by case/whitespace slips past this check and hits
    // the DB's unique constraint instead, surfacing as an opaque 500.
    const normalizedEmail = body.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) return fail('email_exists', 409);

    // Company assignment: non-admin creators may only attach team members to
    // THEIR OWN company. Team roles are force-scoped to the creator's company;
    // a non-admin can never set an arbitrary companyId from the request body.
    // (For `owner` this initial value is provisional — it's overwritten below
    // with their own billing-shell company regardless of what's set here.)
    let companyId: string | null = null;
    if (targetRole === 'operator' && scope.role === 'operator') {
      // "العمال": an operator adding a staff account to its OWN company.
      // Same role, same companyId, no new Company row — the body's
      // companyId/companyName are ignored for safety.
      if (!scope.companyId) return fail('creator_has_no_company', 400);
      companyId = scope.companyId;
    } else if (targetRole === 'operator') {
      // Admin-created operating company (the only other caller canAssignRole
      // lets through for 'operator' — see assignable-roles.ts). There's no existing company
      // to pick from here — the "Add User" form collects a plain company
      // name and this route creates the Company row for it, active
      // immediately (admin-initiated manual onboarding, same as the "activate
      // now" toggle on the /clients "Add operating company" form). See
      // PATCH /api/users/[id] for the equivalent when converting an EXISTING
      // user to operator instead of creating a brand-new one.
      const companyName = body.companyName?.trim();
      if (!companyName) return fail('missing_company_name', 400);
      try {
        const newCompany = await prisma.company.create({
          data: {
            name: companyName,
            type: 'operator',
            status: 'active',
            contactName: body.name.trim(),
            contactEmail: normalizedEmail,
            contactPhone: normalizePhoneForStorage(body.phone ?? ''),
          },
        });
        companyId = newCompany.id;
      } catch (err) {
        // Company.contactEmail is unique — collides only if this exact email
        // already registered a company through some other path.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return fail('company_contact_email_exists', 409);
        }
        throw err;
      }
    } else if (scope.role === 'admin') {
      companyId = body.companyId ?? null;
      // A cleaning/maintenance supervisor or worker created by the admin
      // WITHOUT a company silently becomes invisible everywhere that scopes
      // by companyId (operators can never see them, GET /api/users' operator
      // branch requires !!u.companyId, task assignment pickers, etc). Reject
      // it here instead of creating a company-less "ghost" team member.
      if (roleRequiresCompany(targetRole) && !companyId) {
        return fail('missing_company', 400);
      }
    } else if (roleRequiresCompany(targetRole)) {
      // Must have a company to attach the team member to.
      if (!scope.companyId) return fail('creator_has_no_company', 400);
      companyId = scope.companyId;
    } else {
      // owner created by an operator: platform-wide partner, no forced
      // company (and the body's companyId is ignored for safety) — an owner
      // is never billed, so this stays permanently null (see below).
      companyId = null;
    }

    // Worker roles are always "ملازم" to exactly one supervisor: a
    // cleaning_supervisor/maintenance_supervisor creating their own worker
    // gets themself, forcing out any supervisorId the client tried to send.
    // An admin/operator creating a worker must name a valid supervisor
    // (existing, active, the matching supervisor role, same company) —
    // this is the actual server-side enforcement behind "a worker can't be
    // assigned to another supervisor's crew" (see also PATCH /api/tasks/[id]
    // and canDistribute in lib/task-permissions.ts).
    let supervisorId: string | null = null;
    const requiredSupervisorRole = supervisorRoleForWorkerRole(targetRole);
    if (requiredSupervisorRole) {
      if (scope.role === requiredSupervisorRole) {
        supervisorId = scope.userId;
      } else {
        const suppliedId = body.supervisorId;
        if (!suppliedId) return fail('missing_supervisor', 400);
        const supervisor = await prisma.user.findUnique({ where: { id: suppliedId } });
        if (
          !supervisor ||
          !supervisor.isActive ||
          supervisor.role !== requiredSupervisorRole ||
          supervisor.companyId !== companyId
        ) {
          return fail('invalid_supervisor', 400);
        }
        supervisorId = supervisor.id;
      }
    }

    // Honor an explicit id only when it isn't a client-side throwaway id
    // (the add-user form sends a "tmp-…" placeholder for its optimistic update;
    // the DB assigns the real cuid).
    const explicitId = body.id && !body.id.startsWith('tmp-') ? body.id : undefined;

    const created = await prisma.user.create({
      data: {
        ...(explicitId ? { id: explicitId } : {}),
        name: body.name,
        email: normalizedEmail,
        phone: normalizePhoneForStorage(body.phone ?? ''),
        role: targetRole,
        avatar: body.avatar ?? null,
        companyId,
        supervisorId,
        isActive: body.isActive ?? true,
        // Owner creation only ever reaches here from an operator session (see
        // the owner_creation_operator_only guard above) — stamp the creating
        // company so the owner is linked to it from the very first moment
        // (surfaces in الملاك الشركاء and this operator's users list without
        // waiting for a property to connect them).
        ...(targetRole === 'owner' ? { managedByCompanyId: scope.companyId } : {}),
        // Admin-team role: only reachable by the root admin / CEO (the guard
        // above rejects targetRole 'admin' for everyone else). null/omitted =
        // an unrestricted root admin — deliberate, so the CEO can still mint
        // a peer if ever needed.
        ...(targetRole === 'admin' && body.adminRole !== undefined
          ? { adminRole: body.adminRole ?? null }
          : {}),
      },
    });

    return ok(mapUser(created), { status: 201 });
  });
}
