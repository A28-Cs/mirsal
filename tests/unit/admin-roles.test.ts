// VIORA — admin-team role matrix invariants (RBAC redesign, 2026-08-24).
//
// The matrix in lib/admin-roles.ts is the approved «مصفوفة صلاحيات الفريق
// الإداري» document transcribed into code: 8 roles × 22 modules = 176 explicit
// view/create/edit/delete decisions. These tests pin its SHAPE (no blanks, no
// silent defaults) and its riskiest DECISIONS (the Separation-of-Duties lines
// the document calls high-risk), so neither can drift without a failing test.

import { describe, it, expect, afterEach } from 'vitest';
import {
  ADMIN_ROLES,
  MODULE_KEYS,
  MODULE_LABELS,
  DEFAULT_ADMIN_ROLE_MATRIX,
  MODULE_ROUTES,
  MODULE_APIS,
  SHARED_ROUTES,
  ACTION_PRESETS,
  presetKeyFor,
  adminRoleCanRoute,
  adminRoleCanApi,
  actionForMethod,
  routeAllowedByAccess,
  apiAllowedByAccess,
  computeModuleAccess,
  getRoleMatrix,
  setRoleMatrix,
  type AdminAction,
} from '@/lib/admin-roles';
import { canAccessRoute, landingRouteForRole, ROUTE_ACCESS } from '@/lib/route-permissions';
import { API_PERMISSIONS, permissionKeyFor, isAllowed } from '@/lib/api-permissions';

describe('matrix shape', () => {
  it('covers all 8 roles', () => {
    expect(Object.keys(DEFAULT_ADMIN_ROLE_MATRIX).sort()).toEqual([...ADMIN_ROLES].sort());
  });

  it('every role decides every one of the 22 modules explicitly — 176 cells, no blanks', () => {
    expect(MODULE_KEYS.length).toBe(22);
    for (const role of ADMIN_ROLES) {
      expect(Object.keys(DEFAULT_ADMIN_ROLE_MATRIX[role]).sort(), `${role} row incomplete`).toEqual(
        [...MODULE_KEYS].sort(),
      );
    }
  });

  it('any write grant implies view (who mutates a module can see it)', () => {
    for (const role of ADMIN_ROLES) {
      for (const m of MODULE_KEYS) {
        const actions = DEFAULT_ADMIN_ROLE_MATRIX[role][m];
        if (actions.length > 0) {
          expect(actions, `${role}/${m} writes without view`).toContain('view');
        }
      }
    }
  });

  it('every module maps to at least one page or API prefix', () => {
    for (const m of MODULE_KEYS) {
      const mapped = MODULE_ROUTES[m].length + MODULE_APIS[m].length;
      expect(mapped, `module ${m} is unreachable`).toBeGreaterThan(0);
    }
  });

  it('every mapped module page exists in ROUTE_ACCESS', () => {
    for (const m of MODULE_KEYS) {
      for (const path of MODULE_ROUTES[m]) {
        expect(ROUTE_ACCESS[path], `module ${m} maps unknown page ${path}`).toBeTruthy();
      }
    }
  });

  it('every mapped API prefix matches at least one real permission key', () => {
    const keys = Object.keys(API_PERMISSIONS);
    for (const m of MODULE_KEYS) {
      for (const prefix of MODULE_APIS[m]) {
        const hit = keys.some((k) => k === prefix || k.startsWith(prefix));
        expect(hit, `module ${m} maps dead API prefix ${prefix}`).toBe(true);
      }
    }
  });
});

describe('method → action mapping', () => {
  it('maps the five methods onto the four matrix actions', () => {
    expect(actionForMethod('GET')).toBe('view');
    expect(actionForMethod('HEAD')).toBe('view');
    expect(actionForMethod('POST')).toBe('create');
    expect(actionForMethod('PUT')).toBe('edit');
    expect(actionForMethod('PATCH')).toBe('edit');
    expect(actionForMethod('DELETE')).toBe('delete');
  });
});

describe('fail-closed', () => {
  it('denies every team role a page mapped to no module', () => {
    for (const role of ADMIN_ROLES) {
      expect(adminRoleCanRoute(role, '/some/new/page')).toBe(false);
      // tenant-workspace pages are deliberately unmapped for team members
      expect(adminRoleCanRoute(role, '/units')).toBe(false);
      expect(adminRoleCanRoute(role, '/service-areas')).toBe(false);
      expect(adminRoleCanRoute(role, '/company-owners')).toBe(false);
    }
  });

  it('denies every team role an API key mapped to no module', () => {
    for (const role of ADMIN_ROLES) {
      expect(adminRoleCanApi(role, 'some-new-resource', 'GET')).toBe(false);
      expect(adminRoleCanApi(role, 'some-new-resource', 'POST')).toBe(false);
    }
  });

  it('keeps the shared shell for every team role (settings page, own session APIs)', () => {
    for (const role of ADMIN_ROLES) {
      expect(SHARED_ROUTES).toContain('/settings');
      expect(adminRoleCanRoute(role, '/settings')).toBe(true);
      expect(adminRoleCanApi(role, 'notifications', 'GET')).toBe(true);
      expect(adminRoleCanApi(role, 'notifications/n1', 'PATCH')).toBe(true);
      expect(adminRoleCanApi(role, 'auth/me', 'GET')).toBe(true);
      expect(adminRoleCanApi(role, 'users', 'GET'), 'hydrate() team-list read').toBe(true);
      expect(adminRoleCanApi(role, 'companies/me', 'GET')).toBe(true);
    }
  });

  it('root admin (adminRole null) stays unrestricted through the public API', () => {
    expect(canAccessRoute('admin', '/financial', null)).toBe(true);
    expect(canAccessRoute('admin', '/some/internal/page', null)).toBe(true);
    const perm = API_PERMISSIONS[permissionKeyFor('admin/settings/payments')!];
    expect(isAllowed(perm, 'admin', 'PATCH', { key: 'admin/settings/payments', adminRole: null })).toBe(true);
  });
});

describe('high-risk decisions from the approved matrix', () => {
  it('الإعدادات العامة: Tech only — every other role denied even read', () => {
    for (const role of ADMIN_ROLES) {
      const expected = role === 'tech';
      expect(adminRoleCanApi(role, 'admin/settings/payments', 'GET'), role).toBe(expected);
      expect(adminRoleCanApi(role, 'admin/settings/email', 'PATCH'), role).toBe(expected);
      expect(adminRoleCanApi(role, 'admin/settings/diagnostics', 'DELETE'), role).toBe(expected);
    }
  });

  it('المالية الحساسة: financial + party-accounts APIs are Finance-exclusive', () => {
    for (const key of ['transactions', 'finance/ledger', 'finance/party-accounts', 'owner-accounts', 'commission-rules', 'transfers']) {
      for (const role of ADMIN_ROLES) {
        const expected = role === 'finance';
        expect(adminRoleCanApi(role, key, 'GET'), `${role} reads ${key}`).toBe(expected);
      }
    }
  });

  it('Sales recruits partner owners but can never touch their money (SoD)', () => {
    expect(adminRoleCanRoute('sales', '/owners')).toBe(true);
    expect(adminRoleCanApi('sales', 'owners', 'POST')).toBe(true);
    expect(adminRoleCanApi('sales', 'owners', 'DELETE')).toBe(false);
    expect(adminRoleCanApi('sales', 'transfers', 'POST')).toBe(false);
    expect(adminRoleCanApi('sales', 'owner-accounts', 'GET')).toBe(false);
    expect(adminRoleCanApi('sales', 'commission-rules', 'PATCH')).toBe(false);
  });

  it('Sales manages operating companies without delete', () => {
    expect(adminRoleCanApi('sales', 'companies', 'POST')).toBe(true);
    expect(adminRoleCanApi('sales', 'companies/c1', 'PATCH')).toBe(true);
    expect(adminRoleCanApi('sales', 'companies/c1', 'DELETE')).toBe(false);
  });

  it('Users are Tech edit-only — no create, no delete (self-escalation guard)', () => {
    expect(adminRoleCanApi('tech', 'users/u1', 'PATCH')).toBe(true);
    expect(adminRoleCanApi('tech', 'users', 'POST')).toBe(false);
    expect(adminRoleCanApi('tech', 'users/u1', 'DELETE')).toBe(false);
    for (const role of ['design', 'marketing', 'sales', 'operations', 'finance'] as const) {
      expect(adminRoleCanRoute(role, '/users'), `${role} must not open /users`).toBe(false);
      expect(adminRoleCanApi(role, 'users/u1', 'PATCH'), `${role} must not edit users`).toBe(false);
    }
  });

  it('Operations runs bookings without delete (cancellation is an edit)', () => {
    expect(adminRoleCanApi('operations', 'bookings', 'POST')).toBe(true);
    expect(adminRoleCanApi('operations', 'bookings/b1', 'PATCH')).toBe(true);
    expect(adminRoleCanApi('operations', 'bookings/b1', 'DELETE')).toBe(false);
    // payment links are the booking's collection workflow
    expect(adminRoleCanApi('operations', 'payments', 'POST')).toBe(true);
  });

  it('Operations owns tasks/calendar/locks in full, but no finance and no settings', () => {
    expect(adminRoleCanApi('operations', 'tasks/t1', 'DELETE')).toBe(true);
    expect(adminRoleCanApi('operations', 'locks/l1/unlock', 'POST')).toBe(true);
    expect(adminRoleCanApi('operations', 'transactions', 'GET')).toBe(false);
    expect(adminRoleCanApi('operations', 'admin/settings/ttlock', 'GET')).toBe(false);
  });

  it('Support: view bookings only (edits escalate), create tasks from complaints, own its inboxes', () => {
    expect(adminRoleCanApi('support', 'bookings', 'GET')).toBe(true);
    expect(adminRoleCanApi('support', 'bookings/b1', 'PATCH')).toBe(false);
    expect(adminRoleCanApi('support', 'tasks', 'POST')).toBe(true);
    expect(adminRoleCanApi('support', 'tasks/t1', 'DELETE')).toBe(false);
    expect(adminRoleCanApi('support', 'contact-requests/c1', 'DELETE')).toBe(true);
    expect(adminRoleCanApi('support', 'support/s1', 'DELETE')).toBe(true);
    expect(adminRoleCanApi('support', 'locks/l1/unlock', 'POST'), 'view-only lock role must not open doors').toBe(false);
  });

  it('Product reads across the platform but writes nothing', () => {
    for (const key of ['bookings', 'tasks', 'channels/sync', 'automations', 'plans', 'landing-cms']) {
      expect(adminRoleCanApi('product', key, 'GET'), `product lost read on ${key}`).toBe(true);
      expect(adminRoleCanApi('product', key, 'POST'), `product must not write ${key}`).toBe(false);
    }
    expect(adminRoleCanApi('product', 'transactions', 'GET')).toBe(false);
  });

  it('الباقات: Finance writes without delete; Marketing/Support read; Design/Operations blocked', () => {
    expect(adminRoleCanApi('finance', 'plans', 'POST')).toBe(true);
    expect(adminRoleCanApi('finance', 'plans/p1', 'PATCH')).toBe(true);
    expect(adminRoleCanApi('finance', 'plans/p1', 'DELETE'), 'plan delete is blocked even for Finance').toBe(false);
    expect(adminRoleCanRoute('marketing', '/plans')).toBe(true);
    expect(adminRoleCanRoute('design', '/plans')).toBe(false);
    expect(adminRoleCanRoute('operations', '/plans')).toBe(false);
  });

  it('محتوى الهبوط: Marketing full, Design writes without delete', () => {
    expect(adminRoleCanApi('marketing', 'landing-cms', 'DELETE')).toBe(true);
    expect(adminRoleCanApi('design', 'landing-cms', 'POST')).toBe(true);
    expect(adminRoleCanApi('design', 'landing-cms', 'DELETE')).toBe(false);
    expect(adminRoleCanApi('design', 'site-content', 'PATCH')).toBe(true);
  });
});

describe('integration through the public checkers', () => {
  it('canAccessRoute honours the matrix for admin-team members', () => {
    expect(canAccessRoute('admin', '/financial', 'finance')).toBe(true);
    expect(canAccessRoute('admin', '/financial', 'operations')).toBe(false);
    expect(canAccessRoute('admin', '/channels', 'tech')).toBe(true);
    expect(canAccessRoute('admin', '/channels', 'finance')).toBe(false);
    // the pre-redesign gap: a scoped admin could OPEN every page client-side
    expect(canAccessRoute('admin', '/users', 'marketing')).toBe(false);
  });

  it('isAllowed delegates admin-team callers to the matrix', () => {
    const perm = API_PERMISSIONS[permissionKeyFor('transactions')!];
    expect(isAllowed(perm, 'admin', 'GET', { key: 'transactions', adminRole: 'finance' })).toBe(true);
    expect(isAllowed(perm, 'admin', 'GET', { key: 'transactions', adminRole: 'product' })).toBe(false);
  });

  it('every team role lands on /dashboard (all rows grant dashboard view)', () => {
    for (const role of ADMIN_ROLES) {
      expect(landingRouteForRole('admin', role)).toBe('/dashboard');
    }
  });

  it('a team role with view on a module can open every page of that module', () => {
    for (const role of ADMIN_ROLES) {
      for (const m of MODULE_KEYS) {
        if (!DEFAULT_ADMIN_ROLE_MATRIX[role][m].includes('view')) continue;
        for (const path of MODULE_ROUTES[m]) {
          expect(adminRoleCanRoute(role, path), `${role} has ${m} view but not ${path}`).toBe(true);
        }
      }
    }
  });
});

describe('Phase 2 — presets, module labels, and the moduleAccess snapshot', () => {
  it('every module has an Arabic + English label', () => {
    for (const m of MODULE_KEYS) {
      expect(MODULE_LABELS[m].ar, `${m} missing an Arabic label`).toBeTruthy();
      expect(MODULE_LABELS[m].en, `${m} missing an English label`).toBeTruthy();
    }
  });

  it('presetKeyFor round-trips every named preset (F/VCE/VE/VC/V/N)', () => {
    for (const p of ACTION_PRESETS) {
      expect(presetKeyFor(p.actions)).toBe(p.key);
    }
  });

  it('presetKeyFor is order-independent and reports CUSTOM for an unnamed combination', () => {
    expect(presetKeyFor(['edit', 'view'])).toBe('VE');
    expect(presetKeyFor(['delete', 'view'])).toBe('CUSTOM'); // view+delete, no create/edit — not one of the six
  });

  it('computeModuleAccess(role) returns exactly that role\'s row from the live matrix', () => {
    for (const role of ADMIN_ROLES) {
      expect(computeModuleAccess(role)).toEqual(getRoleMatrix()[role]);
    }
  });

  it('routeAllowedByAccess/apiAllowedByAccess (client-safe, per-session snapshot) agree with the live-cache checkers', () => {
    for (const role of ADMIN_ROLES) {
      const access = getRoleMatrix()[role];
      for (const m of MODULE_KEYS) {
        for (const path of MODULE_ROUTES[m]) {
          expect(routeAllowedByAccess(access, path), `${role}/${path}`).toBe(adminRoleCanRoute(role, path));
        }
        for (const prefix of MODULE_APIS[m]) {
          for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
            expect(
              apiAllowedByAccess(access, prefix, method),
              `${role}/${prefix}/${method}`,
            ).toBe(adminRoleCanApi(role, prefix, method));
          }
        }
      }
    }
  });

  describe('setRoleMatrix (the DB-refresh hook role-matrix-store.ts calls)', () => {
    afterEach(() => setRoleMatrix(DEFAULT_ADMIN_ROLE_MATRIX));

    it('adminRoleCanRoute/adminRoleCanApi read whatever is currently cached, live', () => {
      // Before: marketing has no `view` on financial, so /financial is denied.
      expect(adminRoleCanRoute('marketing', '/financial')).toBe(false);

      const edited = {
        ...DEFAULT_ADMIN_ROLE_MATRIX,
        marketing: { ...DEFAULT_ADMIN_ROLE_MATRIX.marketing, financial: ['view'] as AdminAction[] },
      };
      setRoleMatrix(edited);

      // After: the SAME checker function, same role, same path — now true,
      // because it always reads getRoleMatrix() rather than a snapshot taken
      // at import time. This is what makes a CEO's PUT to
      // /api/admin/role-permissions take effect without a redeploy.
      expect(adminRoleCanRoute('marketing', '/financial')).toBe(true);
      expect(adminRoleCanApi('marketing', 'transactions', 'GET')).toBe(true);
      expect(adminRoleCanApi('marketing', 'transactions', 'POST'), 'view-only edit did not also grant create').toBe(false);
    });

    it('root admin stays unrestricted regardless of what the cache holds', () => {
      setRoleMatrix({
        ...DEFAULT_ADMIN_ROLE_MATRIX,
        finance: { ...DEFAULT_ADMIN_ROLE_MATRIX.finance, financial: [] },
      } as typeof DEFAULT_ADMIN_ROLE_MATRIX);
      expect(canAccessRoute('admin', '/financial', null)).toBe(true);
    });
  });
});
