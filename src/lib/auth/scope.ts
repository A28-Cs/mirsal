// VIORA — request data-isolation scope.
//
// Resolves the current session user into a "scope" describing what data the
// request is allowed to see, and builds Prisma `where` filters from it.
//
// Roles & visibility:
//   - admin            : platform super-user — sees EVERYTHING (no filter).
//   - operator         : an operating company — sees only its own properties
//                         (and the units/bookings/transactions/tasks under
//                         them), keyed off companyId.
//   - owner            : an individual property owner — sees only the
//                         properties they personally own, keyed off
//                         Property.ownerId (NOT companyId — an owner's
//                         companyId points at their own billing shell, an
//                         unrelated Company used only to hold their
//                         subscription; see prisma schema `Company.type
//                         'owner'`).
//   - cleaning_*        : a cleaning company — sees only tasks routed to it
//   - maintenance_*     : a maintenance company — sees only tasks routed to it
//
// Companies are keyed by the user's companyId. A user with no companyId who is
// not an admin sees nothing (empty result), which is the safe default.

import { getSessionUser, getImpersonatedUserId } from '@/lib/auth/session';
import { resolveEffectiveUser } from '@/lib/auth/impersonation';
import type { UserRole, AdminRole, NotificationType } from '@/types';

/**
 * Notification types that concern running the PLATFORM itself (a tenant
 * company signing up, paying, requesting a trial extension, a sales lead
 * landing) rather than that tenant's own day-to-day operations. There is no
 * single "admin user" to address these to, so they are created with
 * `audience: 'platform'` — see `createNotification` call sites. Reported by a
 * client: "why do I, as an operating company, get alerts about admin/
 * registration/subscription matters?".
 *
 * `audience` is what actually keeps these away from tenants now. This list is
 * kept as a SECOND line of defence, applied to the company-broadcast clause in
 * `notificationWhere`: if a call site ever mislabels a billing event as
 * `audience: 'company'`, it stays invisible to tenants instead of leaking.
 *
 * Types here CAN also be created targeted at a specific company's manager
 * (`audience: 'user'`) for that company's own billing events (e.g. "your
 * subscription payment is due") — the list only constrains the company
 * broadcast clause, never a personally targeted row, so those keep reaching
 * their intended recipient.
 */
export const ADMIN_ONLY_NOTIFICATION_TYPES: NotificationType[] = [
  'company_registered',
  'company_paid',
  'trial_started',
  'trial_expired',
  'trial_extension_requested',
  'trial_extension_approved',
  'subscription_renewed',
  'subscription_payment_failed',
  'subscription_payment_due',
  'subscription_canceled',
  'contact_request_new',
  'order_requested',
];

export interface RequestScope {
  userId: string;
  role: UserRole;
  companyId: string | null;
  /** Platform admin — bypasses all tenant filters. */
  isAdmin: boolean;
  /**
   * Admin-team role. Only set when role = 'admin'. null/undefined = root
   * admin / CEO with no restrictions. Set = scoped by the role matrix in
   * lib/admin-roles.ts.
   */
  adminRole: AdminRole | null;
  /** A cleaning or maintenance company (task-executor tenant). */
  isExecutor: boolean;
  /** A cleaning or maintenance SUPERVISOR (oversees, does not execute). */
  isSupervisor: boolean;
}

const EXECUTOR_ROLES: UserRole[] = [
  'cleaning_supervisor',
  'cleaning_worker',
  'maintenance_supervisor',
  'maintenance_worker',
];

/**
 * Cleaning/maintenance SUPERVISOR roles. They oversee work for their company:
 * they receive tasks assigned to them, distribute them to their workers, and
 * keep oversight of anything they touched (see `taskWhere`).
 */
const SUPERVISOR_ROLES: UserRole[] = [
  'cleaning_supervisor',
  'maintenance_supervisor',
];

/**
 * Resolve the scope for the current request. Returns null when there is no
 * authenticated user. The where-builders treat a null scope as fail-closed
 * (match nothing) so unauthenticated callers never see any tenant's data.
 */
export async function getRequestScope(): Promise<RequestScope | null> {
  const user = await getSessionUser();
  if (!user) return null;

  // A session may be "acting as" another user via the دخول/"Login As" button
  // (see POST /api/auth/impersonate) — a signed cookie separate from the real
  // session, so the caller's own login stays intact underneath. When active,
  // EVERY read/write this request makes must resolve to the impersonated user,
  // not the real caller, or actions taken "as" that user end up scoped/
  // attributed to the caller instead — silently defeating whatever the
  // impersonated role's own restrictions were supposed to be (see
  // ownerSelfRegistered in api/properties/route.ts).
  //
  // Who may act as whom lives in lib/auth/impersonation.ts, shared with the
  // API proxy — the two layers must resolve the SAME identity or a page ends
  // up authorized as one user and scoped as another.
  const effectiveUser = await resolveEffectiveUser(user, await getImpersonatedUserId());

  return {
    userId: effectiveUser.id,
    role: effectiveUser.role,
    companyId: effectiveUser.companyId ?? null,
    isAdmin: effectiveUser.role === 'admin',
    adminRole: effectiveUser.role === 'admin' ? ((effectiveUser.adminRole as AdminRole | null) ?? null) : null,
    isExecutor: EXECUTOR_ROLES.includes(effectiveUser.role),
    isSupervisor: SUPERVISOR_ROLES.includes(effectiveUser.role),
  };
}

/**
 * A sentinel `where` clause that matches NOTHING. Used when a non-admin user
 * has no company assigned (so they can never see other tenants' data).
 */
export const MATCH_NONE = { id: '__none__' } as const;

/**
 * Build a Prisma `where` for the **Property** table (and anything joined to a
 * property via `property: { ... }`).
 *   - unauthenticated  -> match nothing (fail-closed)
 *   - admin            -> undefined (no filter, sees everything)
 *   - operator         -> { companyId }
 *   - owner            -> { ownerId } — an owner's companyId is their own
 *                         billing shell, unrelated to which properties they
 *                         personally own.
 *   - executor         -> only properties their own tasks point at, so a crew
 *                         can read the address of the job they were given
 *                         without browsing the operator's whole portfolio.
 *   - no company       -> match nothing
 */
export function propertyWhere(
  scope: RequestScope | null,
): Record<string, unknown> | { id: string } | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;

  if (scope.role === 'owner') return { ownerId: scope.userId };
  if (scope.isExecutor) return { tasks: { some: taskWhere(scope) } };
  if (scope.companyId) return { companyId: scope.companyId };
  return MATCH_NONE;
}

/**
 * Build a `where` fragment to nest under a relation that points at a property,
 * e.g. for Unit/Booking/Transaction: `{ property: relationPropertyWhere(s) }`.
 * Returns undefined for admin (no filter).
 */
export function relationPropertyWhere(
  scope: RequestScope | null,
): { property: Record<string, unknown> } | { id: string } | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;
  if (scope.role === 'owner') return { property: { ownerId: scope.userId } };
  // Operators (non-executors) and cleaning/maintenance SUPERVISORS can
  // browse the units/records of properties in their own company. Executor
  // *workers* remain blocked (they work off their task list, not the unit
  // catalogue), so only supervisors are exempted from the executor block.
  if (scope.companyId && (!scope.isExecutor || scope.isSupervisor)) {
    return { property: { companyId: scope.companyId } };
  }
  return MATCH_NONE;
}

/**
 * Build a Prisma `where` for the **Unit** table.
 *
 * Identical to `relationPropertyWhere` except for a crew (supervisor or
 * worker): they belong to the cleaning/maintenance company, NOT the operator
 * company that owns the properties, so a company match would hide the very
 * unit their task is about. Scope them to the units their own visible tasks
 * reference — exactly what a task list needs to render "building — unit 12".
 */
export function unitWhere(
  scope: RequestScope | null,
): Record<string, unknown> | { id: string } | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;
  if (scope.isExecutor) return { tasks: { some: taskWhere(scope) } };
  return relationPropertyWhere(scope);
}

/**
 * Build a Prisma `where` for the **SmartLock** table. A lock has no
 * companyId of its own — it is reached only via `unit -> property.companyId`
 * — so this nests `relationPropertyWhere()` one level under `unit`, exactly
 * mirroring how `unitWhere()` scopes the Unit table itself. An operator sees
 * only locks on units inside their own company's properties.
 */
export function smartLockWhere(scope: RequestScope | null):
  | { unit: Record<string, unknown> }
  | { id: string }
  | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;
  const rel = relationPropertyWhere(scope);
  if (rel === undefined) return undefined;
  if ('id' in rel) return rel; // MATCH_NONE sentinel — passthrough
  return { unit: rel };
}

/**
 * Build a Prisma `where` for the **AccessCode** table — nested one further
 * level under its lock: `{ lock: { unit: { property: {...} } } }`.
 */
export function accessCodeWhere(scope: RequestScope | null):
  | { lock: Record<string, unknown> }
  | { id: string }
  | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;
  const lockFilter = smartLockWhere(scope);
  if (lockFilter === undefined) return undefined;
  if ('id' in lockFilter) return lockFilter; // MATCH_NONE sentinel — passthrough
  return { lock: lockFilter };
}

/**
 * Build a Prisma `where` for the **AccessLog** table. Identical nesting to
 * `accessCodeWhere()` — a log is reached only via `lock -> unit -> property`.
 */
export function accessLogWhere(scope: RequestScope | null):
  | { lock: Record<string, unknown> }
  | { id: string }
  | undefined {
  return accessCodeWhere(scope);
}

/**
 * Build a Prisma `where` for the **Task** table.
 *   - admin              -> undefined
 *   - cleaning/maint. supervisor -> tasks assigned TO them (awaiting
 *                          distribution), tasks they created or approved, and
 *                          tasks they distributed to one of their workers.
 *   - owner               -> tasks on properties they personally own
 *                          (dashboard counters / property detail; the /tasks
 *                          API itself never grants the owner role)
 *   - operator            -> tasks of the company's properties ({ companyId })
 *   - executor (worker)   -> tasks routed to the executor company
 *                          ({ assigneeCompanyId }) OR assigned to the user
 *   - otherwise           -> match nothing
 */
export function taskWhere(
  scope: RequestScope | null,
): Record<string, unknown> | { id: string } | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;

  // Supervisor: the middle tier of the assignment hierarchy. An admin/operator
  // assigns a task TO the supervisor, who then distributes it to one of their
  // workers — which moves `assignedTo` off the supervisor and onto the worker.
  // The audit clause is what keeps the task visible after that hand-off, so the
  // supervisor retains oversight and can still approve the finished work.
  // Checked before the generic executor branch since supervisors are also in
  // EXECUTOR_ROLES.
  if (scope.isSupervisor) {
    return {
      OR: [
        { assignedTo: scope.userId },
        { createdBy: scope.userId },
        { approvedBy: scope.userId },
        { auditLog: { some: { actorId: scope.userId, action: 'assign' } } },
      ],
    };
  }

  if (scope.isExecutor) {
    return scope.companyId
      ? { OR: [{ assigneeCompanyId: scope.companyId }, { assignedTo: scope.userId }] }
      : { assignedTo: scope.userId }; // worker without a company: still sees tasks assigned to them
  }

  // Owner: tasks on properties they personally own (read-only surfaces —
  // the dashboard aggregates and property detail; /api/tasks itself never
  // grants `owner`). Their companyId is a billing shell, so falling through
  // to the companyId branch below used to match nothing and the owner
  // dashboard's task counters were permanently zero.
  if (scope.role === 'owner') return { property: { ownerId: scope.userId } };

  if (scope.companyId) return { companyId: scope.companyId };
  return MATCH_NONE;
}

/**
 * Build a Prisma `where` for the **Order** table (Store order requests).
 *   - admin    -> undefined (sees every company's requests, to follow up)
 *   - operator / cleaning_supervisor / cleaning_worker with a companyId
 *              -> that company's own orders ({ companyId }) — shared
 *                 visibility across the whole company, same as tasks, so a
 *                 supervisor can see what a worker ordered.
 *   - otherwise -> match nothing
 */
export function orderWhere(
  scope: RequestScope | null,
): Record<string, unknown> | { id: string } | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined;
  if (scope.companyId) return { companyId: scope.companyId };
  return MATCH_NONE;
}

/**
 * Build a Prisma `where` for the **Notification** table, trusting the SESSION
 * (not a client-supplied userId, which is spoofable).
 *
 * Reach is decided by the row's `audience` column, never by `userId` being
 * null. That distinction is the whole fix: this filter used to treat every
 * userId=null row as a platform-wide broadcast, so one tenant's routine
 * operational alerts — which carry guest names, unit numbers and stay dates —
 * were listed in every other tenant's notification bell by default.
 *
 *   - unauthenticated -> match nothing (fail-closed)
 *   - admin -> everything, no filter (platform super-user). The only role that
 *     sees `audience: 'platform'` rows: company signups, subscription/billing,
 *     trial requests, sales leads.
 *   - worker (cleaning_worker / maintenance_worker) -> ONLY notifications
 *     personally addressed to them. Broadcasts are intentionally excluded so a
 *     technician isn't alerted about tickets assigned to a sibling technician.
 *   - cleaning/maintenance SUPERVISOR -> also strictly personal. Their company
 *     is the cleaning/maintenance firm, not the operating company that owns the
 *     property, so an operator's company broadcast is not theirs to see. Their
 *     actual work reaches them through tasks (see `taskWhere`) and through
 *     personally-addressed assignment notifications.
 *   - owner -> personal, plus company broadcasts about a property they
 *     personally own. Owners CANNOT be scoped by companyId: an owner's
 *     companyId is their own billing shell, unrelated to their properties
 *     (see `propertyWhere`), which is why the row carries `propertyId` as well.
 *   - operator -> personal, plus company broadcasts belonging to their own
 *     company.
 *
 * ADMIN_ONLY_NOTIFICATION_TYPES is still applied to the operator/owner
 * broadcast clause as a second line of defence: `audience` already keeps
 * platform events away from tenants, and this makes a call site that
 * mislabels a billing event as `audience: 'company'` harmless rather than a
 * leak. A personally-targeted copy of an admin-only type (e.g. "your
 * subscription is due", sent to that company's manager) is unaffected — it
 * matches on `{ userId }` regardless of type.
 */
export function notificationWhere(
  scope: RequestScope | null,
): Record<string, unknown> | { id: string } | undefined {
  if (!scope) return MATCH_NONE; // unauthenticated: fail-closed
  if (scope.isAdmin) return undefined; // platform super-user: no filter

  // Personal notifications: the same clause for every non-admin role.
  const personal = { audience: 'user', userId: scope.userId };

  // Executor crew (workers AND supervisors) are strictly personal.
  if (scope.isExecutor) return personal;

  if (scope.role === 'owner') {
    const broadcast = {
      audience: 'company',
      property: { ownerId: scope.userId },
      type: { notIn: ADMIN_ONLY_NOTIFICATION_TYPES },
    };
    return { OR: [personal, broadcast] };
  }

  // Operators and anyone else company-keyed. A non-admin with no company gets
  // personal notifications only — never an unscoped broadcast.
  if (!scope.companyId) return personal;

  const broadcast = {
    audience: 'company',
    companyId: scope.companyId,
    type: { notIn: ADMIN_ONLY_NOTIFICATION_TYPES },
  };
  return { OR: [personal, broadcast] };
}

/**
 * Merge a tenant `where` with an existing filter object. Both may be undefined.
 */
export function mergeWhere(
  base: Record<string, unknown> | undefined,
  tenant: Record<string, unknown> | { id: string } | undefined,
): Record<string, unknown> | undefined {
  if (!base) return tenant as Record<string, unknown> | undefined;
  if (!tenant) return base;
  return { AND: [base, tenant] };
}
