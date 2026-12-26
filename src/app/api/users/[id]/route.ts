// VIORA — Single user API
//   PATCH  /api/users/:id   -> update fields (incl. isActive toggle)
//   DELETE /api/users/:id   -> delete

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapUser } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { canManageAdminUsers, supervisorRoleForWorkerRole } from '@/lib/auth/assignable-roles';
import type { User, AdminRole } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

// role, companyId and isActive are privilege-bearing — only the platform admin
// may mutate an existing user, with TWO narrow exceptions for an operator:
// the non-privileged contact fields (+ isActive) of an owner its own company
// manages (managedByCompanyId), and of its own company's staff accounts
// ("العمال": role operator, same companyId, never itself). See the operator
// branch below. Enforced here in addition to the proxy layer.
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && scope.role !== 'operator') return fail('forbidden', 403);

    const { id } = await params;
    const body = await parseBody<Partial<User> & { adminRole?: AdminRole | null; companyName?: string }>(req);
    if (!body) return fail('invalid_body');

    const isRootAdmin = canManageAdminUsers(scope.role, scope.adminRole);

    // Fetch target user to check if they're an admin. name/email/phone are
    // pulled too — needed below as the contact fields when a role change
    // creates a brand-new operating Company for this user.
    const target = await prisma.user.findUnique({
      where: { id },
      select: { role: true, companyId: true, managedByCompanyId: true, name: true, email: true, phone: true },
    });
    if (!target) return fail('not_found', 404);

    // Converting an EXISTING account into an owner would sidestep the
    // operator-exclusive owner-creation rule (assignable-roles.ts) — an owner
    // account only ever comes into existence through POST /api/users by an
    // operator, which stamps managedByCompanyId. Blocked for every caller,
    // root admin included.
    if (body.role === 'owner' && target.role !== 'owner') {
      return fail('owner_creation_operator_only', 403);
    }

    // ---- Operator branch: edit an owner managed by MY company, or one of
    // MY company's own staff accounts ("العمال"). ----
    // Contact/identity fields plus the activate/deactivate toggle — never
    // role/companyId/adminRole/supervisorId (privilege-bearing, admin-only
    // below). Explicitly rejects a body that carries any of those so a
    // crafted request fails loudly instead of being silently narrowed.
    if (!scope.isAdmin) {
      const isManagedOwner =
        target.role === 'owner' &&
        !!scope.companyId &&
        (target.managedByCompanyId === scope.companyId || target.companyId === scope.companyId);
      const isOwnStaff =
        target.role === 'operator' &&
        !!scope.companyId &&
        target.companyId === scope.companyId &&
        id !== scope.userId; // never your own row (deactivating yourself would lock you out)
      if (!isManagedOwner && !isOwnStaff) return fail('forbidden', 403);
      if (
        body.role !== undefined ||
        body.companyId !== undefined ||
        body.adminRole !== undefined ||
        body.supervisorId !== undefined
      ) {
        return fail('forbidden', 403);
      }

      let ownerEmail: string | undefined;
      if (body.email !== undefined) {
        ownerEmail = body.email.trim().toLowerCase();
        const existing = await prisma.user.findUnique({ where: { email: ownerEmail } });
        if (existing && existing.id !== id) return fail('email_exists', 409);
      }

      const updated = await prisma.user.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(ownerEmail !== undefined ? { email: ownerEmail } : {}),
          ...(body.phone !== undefined ? { phone: normalizePhoneForStorage(body.phone) } : {}),
          ...(body.avatar !== undefined ? { avatar: body.avatar } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        },
      });
      return ok(mapUser(updated));
    }

    // Admin-team members cannot edit admin users or change role/adminRole.
    if (!isRootAdmin && (target.role === 'admin' || body.role === 'admin')) {
      return fail('forbidden', 403);
    }
    if (!isRootAdmin && body.adminRole !== undefined) {
      return fail('forbidden', 403);
    }

    // supervisorId is privilege-bearing the same way role/companyId are: it
    // decides who can distribute tasks to this user (see canDistribute in
    // lib/task-permissions.ts and PATCH /api/tasks/[id]). Validate it against
    // the role/company this update actually results in, same rules as
    // POST /api/users.
    if (body.supervisorId !== undefined) {
      const effectiveRole = body.role !== undefined && isRootAdmin ? body.role : target.role;
      const effectiveCompanyId = body.companyId !== undefined ? body.companyId : target.companyId;
      const requiredSupervisorRole = supervisorRoleForWorkerRole(effectiveRole);
      if (!requiredSupervisorRole) {
        return fail('supervisor_not_applicable', 400);
      }
      if (!body.supervisorId) {
        return fail('supervisor_required', 400);
      }
      const supervisor = await prisma.user.findUnique({ where: { id: body.supervisorId } });
      if (
        !supervisor ||
        !supervisor.isActive ||
        supervisor.role !== requiredSupervisorRole ||
        supervisor.companyId !== effectiveCompanyId
      ) {
        return fail('invalid_supervisor', 400);
      }
    }

    // Same "unique email" guard the create paths (POST /api/users,
    // POST /api/companies/[id]/staff) already enforce — this endpoint was
    // missing it, so an email edit could collide with another account and
    // die on the DB's unique constraint with an opaque 500 instead of a
    // clean 409.
    let normalizedEmail: string | undefined;
    if (body.email !== undefined) {
      normalizedEmail = body.email.trim().toLowerCase();
      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existing && existing.id !== id) return fail('email_exists', 409);
    }

    // Operator company: an admin turning this user into (or editing them as)
    // an operator names the operating company by hand — there's no picker,
    // since a freshly-converted operator has no existing company to attach
    // to. Mirrors the equivalent branch in POST /api/users, but here the
    // user may already BE an operator with a company of their own, in which
    // case a new name just renames it in place instead of creating another.
    const effectiveRole = body.role !== undefined && isRootAdmin ? body.role : target.role;
    let companyIdOverride: string | null | undefined;
    if (effectiveRole === 'operator') {
      const companyName = body.companyName?.trim();
      if (target.role === 'operator' && target.companyId) {
        if (companyName) {
          await prisma.company.update({ where: { id: target.companyId }, data: { name: companyName } });
        }
        companyIdOverride = target.companyId;
      } else {
        // Becoming an operator for the first time (or somehow has none yet)
        // — a company name is required, same as creation.
        if (!companyName) return fail('missing_company_name', 400);
        try {
          const newCompany = await prisma.company.create({
            data: {
              name: companyName,
              type: 'operator',
              status: 'active',
              contactName: (body.name ?? target.name).trim(),
              contactEmail: normalizedEmail ?? target.email,
              contactPhone: normalizePhoneForStorage(body.phone ?? target.phone ?? ''),
            },
          });
          companyIdOverride = newCompany.id;
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            return fail('company_contact_email_exists', 409);
          }
          throw err;
        }
      }
    }
    const finalCompanyId =
      companyIdOverride !== undefined
        ? companyIdOverride
        : body.companyId !== undefined
          ? body.companyId
          : undefined; // undefined = leave the current companyId untouched

    // Orphaned-company cleanup: a cleaning/maintenance supervisor is the
    // only reason their company has any staff visible under it at all (see
    // roleRequiresCompany / the AddUserModal company picker). If this
    // supervisor is leaving their company — role change (e.g. converted to
    // operator) or a straight company reassignment — and no OTHER
    // supervisor of that same role is still attached to it, the company is
    // now unreachable (no manager left to run it), so delete it rather than
    // leave a dead record cluttering the company picker. If another
    // supervisor remains, the company survives and this user's link to it
    // is simply dropped via the companyId update below.
    if (
      (target.role === 'cleaning_supervisor' || target.role === 'maintenance_supervisor') &&
      target.companyId &&
      finalCompanyId !== undefined &&
      finalCompanyId !== target.companyId
    ) {
      const remainingSupervisors = await prisma.user.count({
        where: { role: target.role, companyId: target.companyId, id: { not: id } },
      });
      if (remainingSupervisors === 0) {
        await prisma.company.delete({ where: { id: target.companyId } }).catch(() => {});
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        ...(body.phone !== undefined ? { phone: normalizePhoneForStorage(body.phone) } : {}),
        // role change: only root admin
        ...(body.role !== undefined && isRootAdmin ? { role: body.role } : {}),
        ...(body.avatar !== undefined ? { avatar: body.avatar } : {}),
        ...(finalCompanyId !== undefined ? { companyId: finalCompanyId } : {}),
        ...(body.supervisorId !== undefined ? { supervisorId: body.supervisorId } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        // adminRole change: only the root admin / CEO
        ...(body.adminRole !== undefined && isRootAdmin ? { adminRole: body.adminRole ?? null } : {}),
      },
    });
    return ok(mapUser(updated));
  });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && scope.role !== 'operator') return fail('forbidden', 403);

    const { id } = await params;

    if (!scope.isAdmin) {
      // Operator: may only delete a staff account of its OWN company
      // ("العمال" — role operator, same companyId), never itself.
      const target = await prisma.user.findUnique({ where: { id }, select: { role: true, companyId: true } });
      if (!target) return fail('not_found', 404);
      const isOwnStaff =
        target.role === 'operator' && !!scope.companyId && target.companyId === scope.companyId && id !== scope.userId;
      if (!isOwnStaff) return fail('forbidden', 403);
    } else if (!canManageAdminUsers(scope.role, scope.adminRole)) {
      // Admin-team members cannot delete admin users.
      const target = await prisma.user.findUnique({ where: { id }, select: { role: true } });
      if (target?.role === 'admin') return fail('forbidden', 403);
    }

    // These User relations cascade on delete (see prisma/schema.prisma,
    // migrations 20260809163241_cascade_user_deletion and
    // 20260809170500_cascade_task_audit_actor): deleting a user wipes every
    // property they own/operate — and everything under those properties
    // (units, bookings, tasks, documents, smart locks, ...) — plus every
    // task/ticket/reply/trial-request/task-audit-entry they authored.
    // Payment/Transaction/OwnerAccount rows are financial records and are
    // NOT part of this cascade (optional/unconstrained FKs — they survive).
    // That's a lot to lose to one click, so — same shape as the
    // booking-deletion guard — report the counts and require an explicit
    // ?force=true once the admin has actually seen them.
    const force = new URL(req.url).searchParams.get('force') === 'true';
    if (!force) {
      const [ownedProperties, operatedProperties, createdTasks, supportTickets, supportReplies, trialExtensionRequests, taskAuditEntries] =
        await Promise.all([
          prisma.property.count({ where: { ownerId: id } }),
          prisma.property.count({ where: { operatorId: id } }),
          prisma.task.count({ where: { createdBy: id } }),
          prisma.supportTicket.count({ where: { userId: id } }),
          prisma.supportReply.count({ where: { authorId: id } }),
          prisma.trialExtensionRequest.count({ where: { requestedById: id } }),
          prisma.taskAudit.count({ where: { actorId: id } }),
        ]);
      const blockers = { ownedProperties, operatedProperties, createdTasks, supportTickets, supportReplies, trialExtensionRequests, taskAuditEntries };
      if (Object.values(blockers).some((n) => n > 0)) {
        return fail('user_has_dependent_records', 409, { blockers });
      }
    }

    await prisma.user.delete({ where: { id } });
    return ok({ id });
  });
}
