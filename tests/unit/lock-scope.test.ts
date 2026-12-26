import { describe, it, expect } from 'vitest';
import {
  smartLockWhere,
  accessCodeWhere,
  accessLogWhere,
  type RequestScope,
} from '@/lib/auth/scope';
import { canAccessRoute } from '@/lib/route-permissions';

// Helper to build a scope quickly for a given role/company/user — mirrors the
// helper in task-scope.test.ts.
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

describe('smartLockWhere — operator scoping for smart locks', () => {
  it('admin sees everything (no filter)', () => {
    expect(smartLockWhere(scope({ role: 'admin' }))).toBeUndefined();
  });

  it('operator with a companyId sees only locks on units in their own properties', () => {
    expect(smartLockWhere(scope({ role: 'operator', companyId: 'c1' })))
      .toEqual({ unit: { property: { companyId: 'c1' } } });
  });

  it('operator with NO companyId matches nothing (fail-closed)', () => {
    expect(smartLockWhere(scope({ role: 'operator', companyId: null })))
      .toEqual({ id: '__none__' });
  });

  it('owner is scoped by ownerId via relationPropertyWhere (though owner has no /locks route/API access)', () => {
    expect(smartLockWhere(scope({ role: 'owner', userId: 'u7' })))
      .toEqual({ unit: { property: { ownerId: 'u7' } } });
  });

  it('an executor worker matches nothing (no unit-catalogue browsing)', () => {
    expect(smartLockWhere(scope({ role: 'cleaning_worker', companyId: 'c2' })))
      .toEqual({ id: '__none__' });
  });

  it('unauthenticated (null) matches nothing (fail-closed)', () => {
    expect(smartLockWhere(null)).toEqual({ id: '__none__' });
  });
});

describe('accessCodeWhere / accessLogWhere — nested one level under the lock', () => {
  it('admin sees everything (no filter)', () => {
    expect(accessCodeWhere(scope({ role: 'admin' }))).toBeUndefined();
    expect(accessLogWhere(scope({ role: 'admin' }))).toBeUndefined();
  });

  it('operator sees only codes/logs on locks in their own company', () => {
    const expected = { lock: { unit: { property: { companyId: 'c1' } } } };
    expect(accessCodeWhere(scope({ role: 'operator', companyId: 'c1' }))).toEqual(expected);
    expect(accessLogWhere(scope({ role: 'operator', companyId: 'c1' }))).toEqual(expected);
  });

  it('operator with no companyId matches nothing (fail-closed)', () => {
    expect(accessCodeWhere(scope({ role: 'operator', companyId: null })))
      .toEqual({ id: '__none__' });
    expect(accessLogWhere(scope({ role: 'operator', companyId: null })))
      .toEqual({ id: '__none__' });
  });

  it('unauthenticated (null) matches nothing (fail-closed)', () => {
    expect(accessCodeWhere(null)).toEqual({ id: '__none__' });
    expect(accessLogWhere(null)).toEqual({ id: '__none__' });
  });
});

describe('canAccessRoute — /locks is now shared between admin and operator', () => {
  it('operator may open /locks', () => {
    expect(canAccessRoute('operator', '/locks')).toBe(true);
  });

  it('owner may NOT open /locks', () => {
    expect(canAccessRoute('owner', '/locks')).toBe(false);
  });

  it('cleaning_supervisor and maintenance_supervisor stay withheld from /locks', () => {
    expect(canAccessRoute('cleaning_supervisor', '/locks')).toBe(false);
    expect(canAccessRoute('maintenance_supervisor', '/locks')).toBe(false);
  });
});
