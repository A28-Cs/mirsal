// VIORA — API permission table coverage.
//
// The table in lib/api-permissions.ts is only worth having if it stays
// complete. These tests fail when a new API route ships without an entry, or
// when an entry outlives the route it described — so the table cannot silently
// drift the way per-route auth already did.

import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  API_PERMISSIONS,
  permissionKeyFor,
  isAllowed,
  type ApiPermission,
} from '@/lib/api-permissions';
import { ROUTE_ACCESS } from '@/lib/route-permissions';
import type { UserRole } from '@/types';

const API_DIR = join(process.cwd(), 'src/app/api');

function routeKeys(dir = API_DIR, prefix = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...routeKeys(p, prefix ? `${prefix}/${e}` : e));
    else if (e === 'route.ts' && prefix) out.push(prefix);
  }
  return out;
}

const ROUTES = routeKeys();

describe('coverage', () => {
  it('finds the API routes on disk', () => {
    expect(ROUTES.length).toBeGreaterThan(80);
  });

  it('every API route resolves to a permission entry', () => {
    const missing = ROUTES.filter((r) => permissionKeyFor(r) === null);
    expect(missing, `routes with no entry in API_PERMISSIONS:\n  ${missing.join('\n  ')}`).toEqual([]);
  });

  it('every entry maps to a route that exists (no orphans)', () => {
    // Page-only modules are allowed in the table as forward declarations, so
    // only flag entries that look like API paths but match nothing on disk.
    const pageOnly = new Set(['owners', 'onboarding', 'reports', 'maintenance', 'calendar', 'landing-cms']);
    const orphans = Object.keys(API_PERMISSIONS).filter((k) => {
      if (pageOnly.has(k)) return false;
      return !ROUTES.some((r) => permissionKeyFor(r) === k);
    });
    expect(orphans, `entries with no matching route:\n  ${orphans.join('\n  ')}`).toEqual([]);
  });
});

describe('table shape', () => {
  const entries = Object.entries(API_PERMISSIONS);

  it('never grants a role that does not exist', () => {
    const VALID: UserRole[] = [
      'admin', 'operator', 'owner',
      'cleaning_supervisor', 'cleaning_worker',
      'maintenance_supervisor', 'maintenance_worker',
    ];
    for (const [key, p] of entries) {
      for (const r of [...p.read, ...p.write]) {
        expect(VALID, `${key} grants unknown role "${r}"`).toContain(r);
      }
    }
  });

  it('never lists admin explicitly (admin is a bypass, not a grant)', () => {
    for (const [key, p] of entries) {
      expect([...p.read, ...p.write], `${key} lists admin redundantly`).not.toContain('admin');
    }
  });

  it('grants write only to roles that can also read', () => {
    for (const [key, p] of entries) {
      // Action endpoints expose no GET, so `read` is meaningless for them.
      if (p.machine || p.action) continue;
      const cannotRead = p.write.filter((r) => !p.read.includes(r));
      expect(cannotRead, `${key} lets ${cannotRead.join(',')} write but not read`).toEqual([]);
    }
  });

  it('only flags genuinely GET-less routes as actions', () => {
    // An `action` entry must correspond to a route with no GET handler,
    // otherwise the flag is being used to silence the invariant above.
    for (const [key, p] of entries) {
      if (!p.action) continue;
      expect(p.note, `${key} is an action and must explain why`).toBeTruthy();
      expect(p.read, `${key} is an action, so read must be empty`).toEqual([]);
    }
  });

  it('documents every machine-authenticated route', () => {
    for (const [key, p] of entries) {
      if (!p.machine) continue;
      if (p.machine === 'signature') {
        expect(p.note, `${key} is signature-auth and must say so`).toBeTruthy();
      }
    }
  });
});

describe('no API is looser than its page', () => {
  // The sidebar is the product's stated intent. If a page is admin-only, the
  // matching API must not hand the same data to an operator.
  const PAGE_TO_API: Record<string, string> = {
    '/plans': 'plans',
    '/locks': 'locks',
    '/channels': 'channels/sync',
    '/payments': 'payments',
    '/automations': 'automations',
    '/store': 'products',
  };
  // '/bookings' is NOT in this map — see the documented exception below.

  for (const [page, api] of Object.entries(PAGE_TO_API)) {
    it(`${api} is no looser than ${page}`, () => {
      const allowedOnPage = new Set(ROUTE_ACCESS[page].roles as UserRole[]);
      const perm = API_PERMISSIONS[api];
      const extra = [...perm.read, ...perm.write].filter((r) => !allowedOnPage.has(r));
      expect(extra, `${api} grants ${extra.join(',')} who cannot open ${page}`).toEqual([]);
    });
  }

  // Documented exception: the /users PAGE is admin-only, but the /api/users
  // COLLECTION is deliberately looser — it backs the operator/supervisor
  // "manage my team" flow and the global hydrate() (api.getUsers() runs on every
  // session load). The handler (users/route.ts) enforces MANAGER_ROLES +
  // canAssignRole() and tenant-scopes the result. This divergence is intentional
  // and pinned here so it can't drift silently. users/[id] grants exactly ONE
  // non-admin writer — operator — for the operator-exclusive owner model
  // (2026-08-20): the handler narrows that to the contact fields / isActive of
  // an owner the operator's own company manages (managedByCompanyId), keeps
  // role/companyId/department admin-only, and keeps DELETE admin-only outright.
  it('users collection is looser than /users by exactly the manager roles', () => {
    const MANAGER_EXTRA: UserRole[] = ['operator', 'cleaning_supervisor', 'maintenance_supervisor'];
    const perm = API_PERMISSIONS['users'];
    const granted = new Set([...perm.read, ...perm.write]);
    expect([...granted].sort()).toEqual([...MANAGER_EXTRA].sort());
    // The item route: no readers (no GET handler exists — it is an action
    // entry), and operator is the only non-admin writer.
    const item = API_PERMISSIONS['users/[id]'];
    expect(item.read).toEqual([]);
    expect(item.write).toEqual(['operator']);
    expect(item.action).toBe(true);
  });

  // Documented exception (2026-08-20 owner simplification): the /bookings PAGE
  // became operator-only, but the bookings API keeps owner READ. The owner's
  // /reports statement is folded client-side by buildOwnerStatement(), which
  // needs the owner's own booking rows for revenue/nights — and bookingWhere()
  // narrows an owner to bookings on properties they own. Page access removed
  // is not the same as API read removed; pinned here so it can't drift.
  it('bookings API keeps owner READ after the page went operator-only', () => {
    expect(ROUTE_ACCESS['/bookings'].roles).not.toContain('owner');
    for (const key of ['bookings', 'bookings/[id]']) {
      const perm = API_PERMISSIONS[key];
      expect([...perm.read].sort()).toEqual(['operator', 'owner']);
      expect(perm.write).toEqual(['operator']);
    }
  });
});

describe('owner workspace is reports + financials + own data (2026-08-20)', () => {
  const check = (path: string, role: UserRole | null, method: string) => {
    const key = permissionKeyFor(path)!;
    return isAllowed(API_PERMISSIONS[key] as ApiPermission, role, method);
  };

  it('revokes the operational reads an owner no longer has a page for', () => {
    for (const path of ['payments', 'payments/status', 'messages', 'messages/status', 'products', 'products/p1', 'calendar', 'whatsapp/status']) {
      expect(check(path, 'owner', 'GET'), `owner must not read ${path}`).toBe(false);
      expect(check(path, 'operator', 'GET'), `operator still reads ${path}`).toBe(true);
    }
  });

  it('revokes owner property/unit writes (registering + reassigning is operator work now)', () => {
    for (const path of ['properties', 'properties/p1', 'units', 'units/u1']) {
      for (const method of ['POST', 'PATCH', 'DELETE']) {
        expect(check(path, 'owner', method), `owner must not ${method} ${path}`).toBe(false);
      }
      // Read survives — the owner statement folds properties/units client-side.
      expect(check(path, 'owner', 'GET'), `owner still reads ${path}`).toBe(true);
      expect(check(path, 'operator', 'PATCH'), `operator still writes ${path}`).toBe(true);
    }
  });

  it('keeps the reads the owner workspace actually consumes', () => {
    for (const path of ['dashboard', 'bookings', 'properties', 'units', 'transactions', 'finance/party-accounts', 'owner-accounts', 'commission-rules', 'notifications', 'support']) {
      expect(check(path, 'owner', 'GET'), `owner lost a read it needs: ${path}`).toBe(true);
    }
  });
});

describe('the routes that were exploited', () => {
  const check = (path: string, role: UserRole | null, method: string) => {
    const key = permissionKeyFor(path)!;
    return isAllowed(API_PERMISSIONS[key] as ApiPermission, role, method);
  };

  it('blocks anonymous privilege escalation via users/[id]', () => {
    expect(check('users/abc', null, 'PATCH')).toBe(false);
    // Operators pass the proxy since 2026-08-20 — the handler then restricts
    // them to the contact fields / isActive of owners their own company
    // manages (managedByCompanyId) and rejects role/companyId/department
    // outright; see users/[id]/route.ts. Every other non-admin stays blocked
    // here at the table.
    expect(check('users/abc', 'operator', 'PATCH')).toBe(true);
    expect(check('users/abc', 'cleaning_worker', 'PATCH')).toBe(false);
    expect(check('users/abc', 'owner', 'PATCH')).toBe(false);
    expect(check('users/abc', 'admin', 'PATCH')).toBe(true);
  });

  it('blocks anonymous remote unlock, but allows an operator (row-scoped elsewhere)', () => {
    expect(check('locks/abc/unlock', null, 'POST')).toBe(false);
    expect(check('locks/abc/unlock', 'cleaning_worker', 'POST')).toBe(false);
    // Operators are now granted the role-level unlock action — smartLockWhere()
    // in lib/auth/scope.ts is what actually stops them acting on a lock outside
    // their own company, not this table.
    expect(check('locks/abc/unlock', 'operator', 'POST')).toBe(true);
    expect(check('locks/abc/unlock', 'admin', 'POST')).toBe(true);
  });

  it('resolves the unlock sub-route, not the locks collection', () => {
    expect(permissionKeyFor('locks/abc/unlock')).toBe('locks/[id]/unlock');
    expect(permissionKeyFor('locks/abc')).toBe('locks/[id]');
    expect(permissionKeyFor('locks')).toBe('locks');
  });

  it('stops a worker from deleting a booking', () => {
    expect(check('bookings/b1', 'cleaning_worker', 'DELETE')).toBe(false);
    expect(check('bookings/b1', 'owner', 'DELETE')).toBe(false); // owners read only
    expect(check('bookings/b1', 'owner', 'GET')).toBe(true);
    expect(check('bookings/b1', 'operator', 'DELETE')).toBe(true);
  });

  it('keeps money movement away from owners; operators settle their own owners', () => {
    // Operator POST is a sanctioned product flow (2026-08-20 model: the
    // operating company manages its owners' financials): the "تسوية" settle
    // action on الملاك الشركاء posts an owner_settlement here, row/company-
    // scoped server-side in recordOwnerSettlement/recordInternalTransfer.
    expect(check('transfers', 'operator', 'POST')).toBe(true);
    expect(check('transfers', 'owner', 'POST'), 'owner must not move money').toBe(false);
    expect(check('transfers', 'owner', 'GET')).toBe(true);
    expect(check('transfers', 'admin', 'POST')).toBe(true);
  });

  it('the marketplace catalogue is admin-managed: operator/cleaning crew read only, nobody else writes', () => {
    for (const r of ['operator', 'cleaning_supervisor', 'cleaning_worker'] as UserRole[]) {
      expect(check('products', r, 'GET'), `${r} should read the catalogue`).toBe(true);
      expect(check('products', r, 'POST'), `${r} must not list a product`).toBe(false);
      expect(check('products', r, 'PATCH'), `${r} must not edit a product`).toBe(false);
      expect(check('products', r, 'DELETE'), `${r} must not delete a product`).toBe(false);
    }
    expect(check('products', 'admin', 'POST')).toBe(true);
  });

  it('fails closed for an unauthenticated caller everywhere', () => {
    for (const [key, p] of Object.entries(API_PERMISSIONS)) {
      if (p.machine) continue;
      expect(isAllowed(p, null, 'GET'), `${key} leaks to anonymous GET`).toBe(false);
      expect(isAllowed(p, null, 'POST'), `${key} leaks to anonymous POST`).toBe(false);
    }
  });
});
