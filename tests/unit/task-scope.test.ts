import { describe, it, expect } from 'vitest';
import {
  taskWhere,
  relationPropertyWhere,
  notificationWhere,
  ADMIN_ONLY_NOTIFICATION_TYPES,
  type RequestScope,
} from '@/lib/auth/scope';
import { canAccessRoute, landingRouteForRole, routeLabel } from '@/lib/route-permissions';

// Helper to build a scope quickly for a given role/company/user.
function scope(partial: Partial<RequestScope> & { role: RequestScope['role'] }): RequestScope {
  const isExecutor = [
    'cleaning_supervisor',
    'cleaning_worker',
    'maintenance_supervisor',
    'maintenance_worker',
  ].includes(partial.role);
  const isSupervisor = ['cleaning_supervisor', 'maintenance_supervisor'].includes(partial.role);
  return {
    userId: partial.userId ?? 'u-test',
    role: partial.role,
    companyId: partial.companyId ?? null,
    isAdmin: partial.role === 'admin',
    adminRole: partial.adminRole ?? null,
    isExecutor: partial.isExecutor ?? isExecutor,
    isSupervisor: partial.isSupervisor ?? isSupervisor,
  };
}

describe('taskWhere — supervisor scoping (requirement 8)', () => {
  // taskWhere()'s supervisor branch (src/lib/auth/scope.ts) is identity-based,
  // not company-based: a supervisor sees a task if THEY personally touched it
  // (assigned to them, created by them, approved by them), OR if they were
  // the one who last handed it off to a worker (auditLog action:'assign') —
  // that audit clause is what keeps oversight after the hand-off moves
  // `assignedTo` onto the worker. There is deliberately no `companyId` term:
  // this mirrors the executor/worker branch just below, which also keeps
  // `{ assignedTo: userId }` visible even without a company. Every clause is
  // keyed to the SESSION's own `scope.userId` (never client-supplied), so
  // this can't leak another tenant's tasks — it can only ever surface tasks
  // this exact authenticated user is already personally tied to.
  it('cleaning_supervisor sees tasks assigned to, created by, approved by, or last handed off by them', () => {
    const where = taskWhere(scope({ role: 'cleaning_supervisor', userId: 'u3', companyId: 'c2' }));
    expect(where).toEqual({
      OR: [
        { assignedTo: 'u3' },
        { createdBy: 'u3' },
        { approvedBy: 'u3' },
        { auditLog: { some: { actorId: 'u3', action: 'assign' } } },
      ],
    });
  });

  it('maintenance_supervisor is scoped the same way', () => {
    const where = taskWhere(scope({ role: 'maintenance_supervisor', userId: 'u5', companyId: 'c3' }));
    expect(where).toEqual({
      OR: [
        { assignedTo: 'u5' },
        { createdBy: 'u5' },
        { approvedBy: 'u5' },
        { auditLog: { some: { actorId: 'u5', action: 'assign' } } },
      ],
    });
  });

  it('a supervisor with NO company still sees their own personally-tied tasks (identity-scoped, not company-scoped)', () => {
    const where = taskWhere(scope({ role: 'cleaning_supervisor', userId: 'u3', companyId: null }));
    expect(where).toEqual({
      OR: [
        { assignedTo: 'u3' },
        { createdBy: 'u3' },
        { approvedBy: 'u3' },
        { auditLog: { some: { actorId: 'u3', action: 'assign' } } },
      ],
    });
  });

  it('a worker (executor, non-supervisor) still sees company OR self-assigned tasks', () => {
    const where = taskWhere(scope({ role: 'cleaning_worker', userId: 'u4', companyId: 'c2' }));
    expect(where).toEqual({
      OR: [{ assigneeCompanyId: 'c2' }, { assignedTo: 'u4' }],
    });
  });

  it('operator sees all tasks of its company (unchanged)', () => {
    const where = taskWhere(scope({ role: 'operator', userId: 'u2', companyId: 'c1' }));
    expect(where).toEqual({ companyId: 'c1' });
  });

  it('admin sees everything (no filter)', () => {
    expect(taskWhere(scope({ role: 'admin', userId: 'u1' }))).toBeUndefined();
  });

  it('unauthenticated (null scope) matches nothing', () => {
    expect(taskWhere(null)).toEqual({ id: '__none__' });
  });
});

describe('maintenance_supervisor sidebar routes (maintenance-focused set)', () => {
  // The ONLY routes the maintenance supervisor's sidebar should expose.
  const allowedRoutes = [
    '/units',        // follow unit status
    '/tasks',        // operational tasks — labelled "الصيانة" for this role
                     // since /maintenance was merged into it (2026-08-22)
    '/support',      // technical support
    '/settings',     // settings
  ];

  // Everything else must be hidden from the maintenance supervisor.
  const forbiddenRoutes = [
    '/dashboard',
    '/bookings',
    '/properties',
    '/reports',
    '/payments',
    '/automations',
    '/store',
    // '/users' deliberately NOT forbidden — supervisors use it (scoped to
    // their own team) to add their workers, see ROUTE_ACCESS['/users'].
    '/owners',
    '/channels',
    '/financial',
    '/locks',
    '/plans',
  ];

  it('grants the maintenance_supervisor exactly the maintenance-focused routes', () => {
    for (const path of allowedRoutes) {
      expect(canAccessRoute('maintenance_supervisor', path)).toBe(true);
    }
  });

  it('withholds every non-maintenance module from the maintenance_supervisor', () => {
    for (const path of forbiddenRoutes) {
      expect(canAccessRoute('maintenance_supervisor', path)).toBe(false);
    }
  });

  it('lands maintenance roles on /tasks — the page that absorbed /maintenance', () => {
    for (const role of ['maintenance_supervisor', 'maintenance_worker'] as const) {
      const landing = landingRouteForRole(role);
      expect(landing, `${role} landing`).toBe('/tasks');
      expect(canAccessRoute(role, landing)).toBe(true);
    }
  });

  it('calls the merged workspace "الصيانة" for maintenance roles only', () => {
    // The nav keeps the retired page's name for the crews whose entire
    // workload is maintenance — this replaced a duplicate sidebar entry
    // pointing at the same page.
    expect(routeLabel('/tasks', 'ar', 'maintenance_supervisor')).toBe('الصيانة');
    expect(routeLabel('/tasks', 'en', 'maintenance_worker')).toBe('Maintenance');
    expect(routeLabel('/tasks', 'ar', 'cleaning_supervisor')).toBe('مهام التشغيل');
    expect(routeLabel('/tasks', 'ar', 'operator')).toBe('مهام التشغيل');
  });
});

describe('cleaning_supervisor sidebar routes (cleaning-focused set)', () => {
  // The ONLY routes the cleaning supervisor's sidebar should expose.
  const allowedRoutes = [
    '/units',        // follow unit status
    '/tasks',        // operational tasks
    '/support',      // technical support
    '/settings',     // settings
  ];

  // Everything else must be hidden from the cleaning supervisor. Maintenance
  // is no longer a route to deny — it merged into '/tasks' (2026-08-22), which
  // this role legitimately opens. What keeps a cleaning supervisor away from
  // maintenance work is row scoping, asserted separately below: it only ever
  // manages `cleaning`-type tasks (see managesTaskType() in
  // lib/task-permissions.ts), per the client's 2026-08-16 request to drop the
  // read-only "linked requests" view entirely.
  const forbiddenRoutes = [
    '/dashboard',
    '/bookings',
    '/properties',
    '/reports',
    '/payments',
    '/automations',
    '/store',
    // '/users' deliberately NOT forbidden — supervisors use it (scoped to
    // their own team) to add their workers, see ROUTE_ACCESS['/users'].
    '/owners',
    '/channels',
    '/financial',
    '/locks',
    '/plans',
  ];

  it('grants the cleaning_supervisor exactly the cleaning-focused routes', () => {
    for (const path of allowedRoutes) {
      expect(canAccessRoute('cleaning_supervisor', path)).toBe(true);
    }
  });

  it('withholds every non-relevant module from the cleaning_supervisor', () => {
    for (const path of forbiddenRoutes) {
      expect(canAccessRoute('cleaning_supervisor', path)).toBe(false);
    }
  });

  it('lands the cleaning_supervisor on /tasks after login', () => {
    const landing = landingRouteForRole('cleaning_supervisor');
    expect(landing).toBe('/tasks');
    expect(canAccessRoute('cleaning_supervisor', landing)).toBe(true);
  });
});

describe('relationPropertyWhere — unit/booking visibility by company', () => {
  function scope(partial: Partial<RequestScope> & { role: RequestScope['role'] }): RequestScope {
    const isExecutor = [
      'cleaning_supervisor',
      'cleaning_worker',
      'maintenance_supervisor',
      'maintenance_worker',
    ].includes(partial.role);
    const isSupervisor = ['cleaning_supervisor', 'maintenance_supervisor'].includes(partial.role);
    return {
      userId: partial.userId ?? 'u-test',
      role: partial.role,
      companyId: partial.companyId ?? null,
      isAdmin: partial.role === 'admin',
      adminRole: partial.adminRole ?? null,
      isExecutor: partial.isExecutor ?? isExecutor,
      isSupervisor: partial.isSupervisor ?? isSupervisor,
    };
  }

  it('operator sees units of its own company', () => {
    expect(relationPropertyWhere(scope({ role: 'operator', companyId: 'c1' })))
      .toEqual({ property: { companyId: 'c1' } });
  });

  it('cleaning_supervisor CAN now browse units of its company (c2)', () => {
    expect(relationPropertyWhere(scope({ role: 'cleaning_supervisor', companyId: 'c2' })))
      .toEqual({ property: { companyId: 'c2' } });
  });

  it('maintenance_supervisor CAN browse units of its company (c3)', () => {
    expect(relationPropertyWhere(scope({ role: 'maintenance_supervisor', companyId: 'c3' })))
      .toEqual({ property: { companyId: 'c3' } });
  });

  it('cleaning_worker remains blocked from browsing the unit catalogue', () => {
    expect(relationPropertyWhere(scope({ role: 'cleaning_worker', companyId: 'c2' })))
      .toEqual({ id: '__none__' });
  });

  it('maintenance_worker remains blocked from browsing the unit catalogue', () => {
    expect(relationPropertyWhere(scope({ role: 'maintenance_worker', companyId: 'c3' })))
      .toEqual({ id: '__none__' });
  });

  it('admin sees everything (no filter)', () => {
    expect(relationPropertyWhere(scope({ role: 'admin' }))).toBeUndefined();
  });

  it('unauthenticated (null) matches nothing', () => {
    expect(relationPropertyWhere(null)).toEqual({ id: '__none__' });
  });
});

describe('notificationWhere — reach is decided by `audience`, never by a null userId', () => {
  // The bug this replaces: every clause below used to be
  // `{ userId: null, type: { notIn: ADMIN_ONLY } }`, which matches EVERY
  // broadcast on the platform regardless of which company produced it. Since
  // operational alerts embed guest names, unit numbers and stay dates, one
  // tenant's routine booking alert was listed in every other tenant's bell.
  const personal = (userId: string) => ({ audience: 'user', userId });

  it('maintenance_worker sees ONLY notifications addressed to them (no broadcasts)', () => {
    expect(notificationWhere(scope({ role: 'maintenance_worker', userId: 'u6', companyId: 'c3' })))
      .toEqual(personal('u6'));
  });

  it('cleaning_worker sees ONLY notifications addressed to them (no broadcasts)', () => {
    expect(notificationWhere(scope({ role: 'cleaning_worker', userId: 'u4', companyId: 'c2' })))
      .toEqual(personal('u4'));
  });

  // Supervisors changed behaviour here. They used to receive every operational
  // broadcast; now they are strictly personal. Their companyId is the
  // cleaning/maintenance firm, NOT the operating company that owns the
  // property, so an operator's company broadcast was never theirs to read —
  // matching it would have required ignoring the tenant boundary again. Their
  // work still reaches them via taskWhere() and personal assignment alerts.
  it('maintenance_supervisor is strictly personal — an operator broadcast is not theirs', () => {
    expect(notificationWhere(scope({ role: 'maintenance_supervisor', userId: 'u5', companyId: 'c3' })))
      .toEqual(personal('u5'));
  });

  it('cleaning_supervisor is strictly personal', () => {
    expect(notificationWhere(scope({ role: 'cleaning_supervisor', userId: 'u3', companyId: 'c2' })))
      .toEqual(personal('u3'));
  });

  it('operator sees personal notifications OR broadcasts belonging to their OWN company', () => {
    expect(notificationWhere(scope({ role: 'operator', userId: 'u2', companyId: 'c1' })))
      .toEqual({
        OR: [
          personal('u2'),
          {
            audience: 'company',
            companyId: 'c1',
            type: { notIn: ADMIN_ONLY_NOTIFICATION_TYPES },
          },
        ],
      });
  });

  // The regression this whole change exists to prevent.
  it("an operator's broadcast clause is pinned to their own companyId, so another tenant's cannot match", () => {
    const a = notificationWhere(scope({ role: 'operator', userId: 'u2', companyId: 'company-a' }));
    const b = notificationWhere(scope({ role: 'operator', userId: 'u9', companyId: 'company-b' }));
    const broadcastClause = (w: unknown) =>
      (w as { OR: Array<Record<string, unknown>> }).OR[1];
    expect(broadcastClause(a)).toMatchObject({ companyId: 'company-a' });
    expect(broadcastClause(b)).toMatchObject({ companyId: 'company-b' });
    expect(broadcastClause(a)).not.toEqual(broadcastClause(b));
    // And no clause may be satisfied by audience alone.
    expect(JSON.stringify(a)).not.toContain('"userId":null');
  });

  // Owners cannot be scoped by companyId: an owner's companyId is their own
  // billing shell, unrelated to the properties they own (see propertyWhere).
  // They are scoped through the notification's propertyId instead.
  it('owner sees personal notifications OR broadcasts about properties they personally own', () => {
    expect(notificationWhere(scope({ role: 'owner', userId: 'u7', companyId: 'billing-shell' })))
      .toEqual({
        OR: [
          personal('u7'),
          {
            audience: 'company',
            property: { ownerId: 'u7' },
            type: { notIn: ADMIN_ONLY_NOTIFICATION_TYPES },
          },
        ],
      });
  });

  it('owner scoping never mentions their billing-shell companyId', () => {
    const where = notificationWhere(scope({ role: 'owner', userId: 'u7', companyId: 'billing-shell' }));
    expect(JSON.stringify(where)).not.toContain('billing-shell');
  });

  it('a non-admin with no company gets personal notifications only — never an unscoped broadcast', () => {
    expect(notificationWhere(scope({ role: 'operator', userId: 'u8', companyId: null })))
      .toEqual(personal('u8'));
  });

  it('admin sees everything, no filter (platform super-user) — the only role that sees audience:platform', () => {
    expect(notificationWhere(scope({ role: 'admin', userId: 'u1' }))).toBeUndefined();
  });

  it('unauthenticated (null) matches nothing (fail-closed)', () => {
    expect(notificationWhere(null)).toEqual({ id: '__none__' });
  });

  // Defence in depth: `audience` already keeps platform events away from
  // tenants, and this keeps a call site that mislabels a billing event as
  // audience:'company' from becoming a leak.
  it('tenant broadcast clauses still exclude the admin-only types', () => {
    for (const role of ['operator', 'owner'] as const) {
      const where = notificationWhere(scope({ role, userId: 'u2', companyId: 'c1' })) as {
        OR: Array<{ type?: { notIn: string[] } }>;
      };
      expect(where.OR[1].type?.notIn).toEqual(ADMIN_ONLY_NOTIFICATION_TYPES);
    }
  });
});
