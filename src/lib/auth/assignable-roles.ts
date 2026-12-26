// VIORA — who may create which user roles.
//
// Single source of truth shared by the "add user" form (to limit the role
// dropdown) and the POST /api/users route (to enforce it server-side). Keeping
// both on the same map means the UI and the security check can never drift.
//
// Rules:
//   - Root admin / CEO (role = 'admin', adminRole = null): the platform owner —
//     may create ANY role EXCEPT `owner` (see below), including other admins
//     and operating companies.
//   - Admin-team member (role = 'admin', adminRole set): treated like the
//     root admin for creating non-admin roles, but CANNOT create or modify
//     admin users or change any user's adminRole field.
//   - operator (شركة التشغيل): manages their own teams. May create the
//     execution/partner roles that work under them — cleaning & maintenance
//     supervisors/workers and owners — plus "العمال": staff accounts of its
//     OWN operating company (role = 'operator', same companyId; POST
//     /api/users never creates a new Company for these).
//     May NOT create an admin, and may not create an operator for a
//     DIFFERENT company (that's the admin-only onboarding path).
//   - cleaning_supervisor: may create cleaning workers (own team).
//   - maintenance_supervisor: may create maintenance workers (own team).
//   - everyone else: may not create users.
//
// OWNER CREATION IS OPERATOR-EXCLUSIVE (نموذج الصلاحيات 2026-08-20): a
// property owner account is always created by — and linked to — the
// operating company that manages them (User.managedByCompanyId is stamped in
// POST /api/users). The admin is deliberately NOT in the list: every other
// creation surface (admin Add User, admin staff tab, public /register with
// type 'owner', role conversion via PATCH /api/users/[id]) is closed, so the
// operator flow is the single door. An admin who genuinely must add an owner
// on a company's behalf uses "Login As" (impersonation) on that operator,
// which correctly attributes + links the new owner to that company.

import type { UserRole, AdminRole } from '@/types';

const ASSIGNABLE: Record<UserRole, UserRole[]> = {
  admin: [
    'admin',
    'operator',
    'cleaning_supervisor',
    'cleaning_worker',
    'maintenance_supervisor',
    'maintenance_worker',
  ],
  operator: [
    'operator',
    'cleaning_supervisor',
    'cleaning_worker',
    'maintenance_supervisor',
    'maintenance_worker',
    'owner',
  ],
  cleaning_supervisor: ['cleaning_worker'],
  maintenance_supervisor: ['maintenance_worker'],
  cleaning_worker: [],
  maintenance_worker: [],
  owner: [],
};

/** The roles `creatorRole` is allowed to assign to a newly created user. */
export function assignableRoles(creatorRole: UserRole | undefined): UserRole[] {
  if (!creatorRole) return [];
  return ASSIGNABLE[creatorRole] ?? [];
}

/** May `creatorRole` create a user with `targetRole`? */
export function canAssignRole(
  creatorRole: UserRole | undefined,
  targetRole: UserRole,
): boolean {
  return assignableRoles(creatorRole).includes(targetRole);
}

/**
 * May this caller mutate admin-level fields on a user record?
 * Only the root admin / CEO (role = 'admin' AND adminRole = null/undefined) may:
 *   - create or edit users whose role is 'admin'
 *   - set or change the `adminRole` field on any user
 * Admin-team members can manage non-admin users but cannot elevate privileges
 * (this is the self-escalation guard from the RBAC matrix: Tech edits users
 * but can never mint or promote an admin).
 */
export function canManageAdminUsers(
  role: UserRole | undefined,
  adminRole: AdminRole | null | undefined,
): boolean {
  return role === 'admin' && !adminRole;
}

/**
 * Roles whose accounts belong to a tenant company and therefore must inherit
 * the creator's companyId (so data isolation surfaces them under that tenant).
 * Owners are platform-wide partners and are not force-scoped.
 */
const COMPANY_SCOPED_ROLES: UserRole[] = [
  'cleaning_supervisor',
  'cleaning_worker',
  'maintenance_supervisor',
  'maintenance_worker',
];

export function roleRequiresCompany(role: UserRole): boolean {
  return COMPANY_SCOPED_ROLES.includes(role);
}

/**
 * The supervisor role that owns a given worker role, or null if `role` isn't
 * a worker role at all. A worker is always "ملازم" to exactly one supervisor
 * account (User.supervisorId) — set at creation time and enforced on task
 * distribution (see lib/task-permissions.ts canDistribute and
 * api/tasks/[id] PATCH) so one supervisor can never assign/see another
 * supervisor's crew.
 */
const SUPERVISOR_FOR_WORKER: Partial<Record<UserRole, UserRole>> = {
  cleaning_worker: 'cleaning_supervisor',
  maintenance_worker: 'maintenance_supervisor',
};

export function supervisorRoleForWorkerRole(role: UserRole): UserRole | null {
  return SUPERVISOR_FOR_WORKER[role] ?? null;
}
