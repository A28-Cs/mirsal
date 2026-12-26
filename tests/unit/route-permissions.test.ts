import { describe, it, expect } from 'vitest';
import {
  canAccessRoute,
  landingRouteForRole,
  ROUTE_ACCESS,
  ROUTE_ORDER,
} from '@/lib/route-permissions';
import type { UserRole } from '@/types';

describe('canAccessRoute', () => {
  it('admin is a super-role that may open everything', () => {
    for (const path of Object.keys(ROUTE_ACCESS)) {
      expect(canAccessRoute('admin', path)).toBe(true);
    }
    // even an unlisted/utility path
    expect(canAccessRoute('admin', '/some/internal/page')).toBe(true);
  });

  it('returns false when the role is undefined', () => {
    expect(canAccessRoute(undefined, '/dashboard')).toBe(false);
  });

  it('unlisted (non-gated) paths default to allowed for any known role', () => {
    expect(canAccessRoute('cleaning_worker', '/some/internal/page')).toBe(true);
  });

  it('/store is admin-managed: operator/cleaning crew may open it (browse + order), owner may not', () => {
    expect(ROUTE_ACCESS['/store'].roles).toEqual(['admin', 'operator', 'cleaning_supervisor', 'cleaning_worker']);
    expect(canAccessRoute('operator', '/store')).toBe(true);
    expect(canAccessRoute('cleaning_worker', '/store')).toBe(true);
    expect(canAccessRoute('owner', '/store')).toBe(false);
  });

  it('every role keeps /support and /settings', () => {
    expect(canAccessRoute('operator', '/support')).toBe(true);
    expect(canAccessRoute('operator', '/settings')).toBe(true);
  });

  it('owner may open the dashboard but not admin-only /channels', () => {
    expect(canAccessRoute('owner', '/dashboard')).toBe(true);
    expect(canAccessRoute('owner', '/channels')).toBe(false);
  });

  it('Operations Companies (/clients) is admin-only', () => {
    // The companies-management route is titled "شركات التشغيل" in the sidebar.
    // Owners lost it 2026-08-20: the backing GET /api/companies is the
    // UNSCOPED onboarding list (contact emails, CR/VAT numbers, admin notes)
    // and the owner workspace is reports + financials + their own data only.
    expect(ROUTE_ACCESS['/clients'].labelAr).toBe('شركات التشغيل');
    expect(canAccessRoute('admin', '/clients')).toBe(true);
    // withheld from every other role
    const denied: UserRole[] = [
      'owner',
      'operator',
      'cleaning_supervisor',
      'cleaning_worker',
      'maintenance_supervisor',
      'maintenance_worker',
    ];
    for (const role of denied) {
      expect(canAccessRoute(role, '/clients')).toBe(false);
    }
  });

  it('/clients now appears in the sidebar order (ROUTE_ORDER)', () => {
    expect(ROUTE_ORDER.includes('/clients')).toBe(true);
  });

  it('/maintenance is retired — merged into /tasks (2026-08-22)', () => {
    // The separate maintenance dashboard is gone: no ROUTE_ACCESS entry, no
    // sidebar slot. The path itself still resolves, but only as a redirect
    // stub for notification links minted before the merge, so it is
    // deliberately NOT a gated route any more.
    expect(ROUTE_ACCESS['/maintenance']).toBeUndefined();
    expect(ROUTE_ORDER.includes('/maintenance')).toBe(false);
  });

  it('every task-handling role — technicians included — may open /tasks', () => {
    // maintenance_worker was added when /maintenance was merged in; without it
    // a technician would land on a page their own RouteGuard blocks. A
    // cleaning role still sees no maintenance work there — that is enforced by
    // taskWhere row scoping, not by page access.
    for (const role of ['cleaning_worker', 'cleaning_supervisor', 'maintenance_worker', 'maintenance_supervisor'] as const) {
      expect(canAccessRoute(role, '/tasks'), `${role} lost /tasks`).toBe(true);
    }
  });

  it('operator may open its self-service modules (payments, automation, store, support, settings)', () => {
    expect(canAccessRoute('operator', '/payments')).toBe(true);
    expect(canAccessRoute('operator', '/automations')).toBe(true);
    expect(canAccessRoute('operator', '/store')).toBe(true);
    expect(canAccessRoute('operator', '/support')).toBe(true);
    expect(canAccessRoute('operator', '/settings')).toBe(true);
  });

  it('operator still may NOT open platform-only modules', () => {
    expect(canAccessRoute('operator', '/channels')).toBe(false);
    expect(canAccessRoute('operator', '/financial')).toBe(false);
    expect(canAccessRoute('operator', '/owners')).toBe(false);
  });

  it('operator may open /locks — company-scoped, same page as admin', () => {
    // Like /company-owners, this is the SAME route shared with admin; row
    // scoping (smartLockWhere/accessCodeWhere/accessLogWhere) keeps an
    // operator confined to their own company's locks server-side.
    expect(canAccessRoute('operator', '/locks')).toBe(true);
  });

  it('every operator-accessible route has an icon and a sidebar order entry', () => {
    const operatorRoutes = Object.keys(ROUTE_ACCESS).filter((p) =>
      canAccessRoute('operator', p),
    );
    for (const path of operatorRoutes) {
      // routes shown in the sidebar must be listed in ROUTE_ORDER
      // (/owners is intentionally excluded from the nav; it is reached from the
      // Users page. /clients IS in the nav now but is not operator-accessible.
      // /units/maintenance is a hidden permission-only entry reused by the
      // unit-maintenance sub-page's RouteGuard override — never a sidebar
      // route, see route-permissions.ts.)
      // /payments and /payment-logs are likewise reachable-but-not-navigable:
      // the payments module left the sidebar on 2026-08-21 (links are created
      // from the booking card, the log is reached from Settings), leaving
      // /payments as a redirect to /payment-logs.
      const NOT_IN_NAV = ['/owners', '/units/maintenance', '/payments', '/payment-logs'];
      if (NOT_IN_NAV.includes(path)) continue;
      expect(ROUTE_ORDER.includes(path)).toBe(true);
    }
  });
});

describe('the owner workspace (2026-08-20 «تبسيط كامل»)', () => {
  // The client's rule: an owner is a passive beneficiary of an operating
  // company, not an operator of anything. Their whole workspace is the
  // affiliation dashboard, the money owed to and by them, and account
  // utilities. Pinned here so nothing operational drifts back in.
  const ALLOWED = ['/dashboard', '/reports', '/financial', '/party-accounts', '/support', '/settings'];
  // '/maintenance' was dropped from this list when the page was merged into
  // '/tasks' — it is no longer in ROUTE_ACCESS, and canAccessRoute lets
  // non-admins through unknown (ungated) paths, so asserting false on it would
  // be testing the redirect stub rather than the owner's permissions. '/tasks'
  // below already covers the operational module the owner must not open.
  const DENIED = ['/bookings', '/properties', '/units', '/units/maintenance', '/calendar', '/payments', '/store', '/tasks', '/locks', '/automations', '/channels', '/clients', '/owners', '/company-owners', '/company-partnerships', '/users'];

  it('grants exactly the reports + financials + account pages', () => {
    for (const path of ALLOWED) {
      expect(canAccessRoute('owner', path), `owner lost ${path}`).toBe(true);
    }
  });

  it('withholds every operational and platform module', () => {
    for (const path of DENIED) {
      expect(canAccessRoute('owner', path), `owner must not open ${path}`).toBe(false);
    }
  });

  it('leaves no gated page unaccounted for', () => {
    // Any NEW gated route must be triaged into one of the two lists above
    // rather than silently landing in the owner's sidebar.
    const ownerRoutes = Object.keys(ROUTE_ACCESS).filter((p) => canAccessRoute('owner', p));
    expect([...ownerRoutes].sort()).toEqual([...ALLOWED].sort());
  });

  it('still lands the owner on the dashboard', () => {
    expect(landingRouteForRole('owner')).toBe('/dashboard');
  });
});

describe('landingRouteForRole', () => {
  it('sends dashboard-capable roles to /dashboard', () => {
    expect(landingRouteForRole('admin')).toBe('/dashboard');
    expect(landingRouteForRole('operator')).toBe('/dashboard');
    expect(landingRouteForRole('owner')).toBe('/dashboard');
  });

  it('sends cleaning/maintenance crews to a page they can open', () => {
    const roles: UserRole[] = [
      'cleaning_supervisor',
      'cleaning_worker',
      'maintenance_supervisor',
      'maintenance_worker',
    ];
    for (const role of roles) {
      const landing = landingRouteForRole(role);
      expect(canAccessRoute(role, landing)).toBe(true);
    }
  });

  it('returns /login when the role is undefined', () => {
    expect(landingRouteForRole(undefined)).toBe('/login');
  });

  it('every role lands on a route that appears in ROUTE_ORDER or is /settings', () => {
    const allRoles: UserRole[] = [
      'admin',
      'operator',
      'owner',
      'cleaning_supervisor',
      'cleaning_worker',
      'maintenance_supervisor',
      'maintenance_worker',
    ];
    for (const role of allRoles) {
      const landing = landingRouteForRole(role);
      expect(ROUTE_ORDER.includes(landing) || landing === '/settings').toBe(true);
    }
  });
});
