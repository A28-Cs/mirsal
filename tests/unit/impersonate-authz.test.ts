// VIORA — who may "Login As" whom.
//
// The authorization matrix for POST /api/auth/impersonate, pinned as a pure
// decision so it can be read (and broken) without a database. Two callers with
// very different rules share one endpoint, which is exactly the shape that
// drifts silently: an admin may step into any active account, while an
// operating company may step into ONLY the owners its own company manages.

import { describe, it, expect } from 'vitest';
import { impersonationDenial } from '@/app/api/auth/impersonate/route';
import { API_PERMISSIONS, isAllowed, permissionKeyFor } from '@/lib/api-permissions';
import type { UserRole } from '@/types';

const ADMIN = { id: 'admin1', role: 'admin' as UserRole };
const OPERATOR = { id: 'op1', role: 'operator' as UserRole };

const owner = (id = 'own1', isActive = true) => ({ id, role: 'owner' as UserRole, isActive });
const mine = { targetBelongsToRealCompany: true };
const foreign = { targetBelongsToRealCompany: false };

describe('impersonationDenial — admin', () => {
  it('allows any active account', () => {
    for (const role of ['owner', 'operator', 'cleaning_supervisor', 'maintenance_worker'] as UserRole[]) {
      // belongs is irrelevant on the admin path — it is only consulted for operators.
      expect(impersonationDenial(ADMIN, { id: 'u1', role, isActive: true }, foreign)).toBeNull();
    }
  });

  it('refuses an inactive target', () => {
    expect(impersonationDenial(ADMIN, owner('own1', false), foreign)).toEqual({
      status: 400, error: 'user_inactive',
    });
  });

  it('refuses impersonating itself', () => {
    expect(impersonationDenial(ADMIN, { ...ADMIN, isActive: true }, foreign)).toEqual({
      status: 400, error: 'cannot_impersonate_self',
    });
  });
});

describe('impersonationDenial — operator', () => {
  it('allows an active owner its own company manages', () => {
    expect(impersonationDenial(OPERATOR, owner(), mine)).toBeNull();
  });

  it('refuses an owner belonging to another company', () => {
    expect(impersonationDenial(OPERATOR, owner(), foreign)).toEqual({
      status: 403, error: 'forbidden',
    });
  });

  it('refuses every non-owner target, even one inside its own company', () => {
    for (const role of ['admin', 'operator', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] as UserRole[]) {
      expect(
        impersonationDenial(OPERATOR, { id: 'u2', role, isActive: true }, mine),
        `operator must not impersonate a ${role}`,
      ).toEqual({ status: 403, error: 'forbidden' });
    }
  });

  it('refuses a deactivated owner even when it manages them', () => {
    // Deliberate: getRequestScope ignores a cookie pointing at an inactive
    // user, so allowing this would show the operator their OWN data under the
    // owner's banner. Reactivate first, troubleshoot, deactivate again.
    expect(impersonationDenial(OPERATOR, owner('own1', false), mine)).toEqual({
      status: 400, error: 'user_inactive',
    });
  });

  it('refuses impersonating itself', () => {
    expect(impersonationDenial(OPERATOR, { ...OPERATOR, isActive: true }, mine)).toEqual({
      status: 400, error: 'cannot_impersonate_self',
    });
  });
});

describe('impersonationDenial — everyone else', () => {
  it('refuses every other real role outright', () => {
    for (const role of ['owner', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] as UserRole[]) {
      expect(
        impersonationDenial({ id: 'r1', role }, owner(), mine),
        `a ${role} session must not impersonate anyone`,
      ).toEqual({ status: 403, error: 'forbidden' });
    }
  });
});

describe('the proxy judges the acted-as identity, not the raw session', () => {
  // The bug this pins: the proxy used to check the RAW session role while
  // lib/auth/scope.ts scoped rows to the impersonated one. An operator inside
  // «دخول كحساب المالك» was then refused every endpoint the OWNER may read but
  // an operator may not — including the owner's own balance, which is the
  // whole point of the page they land on.
  const ownerOnly = API_PERMISSIONS['finance/party-accounts'];

  it('an owner-only endpoint is closed to an operator but open to an owner', () => {
    expect(isAllowed(ownerOnly, 'operator', 'GET')).toBe(false);
    expect(isAllowed(ownerOnly, 'owner', 'GET')).toBe(true);
  });

  it('and the impersonation controls are judged by the real session', () => {
    // Whatever role a request is acting AS, the exit must stay reachable —
    // proxy.ts special-cases this key back to the real session for that
    // reason, so an operator (the only non-admin that can start one) keeps
    // both POST and DELETE.
    const imp = API_PERMISSIONS['auth/impersonate'];
    expect(isAllowed(imp, 'operator', 'DELETE')).toBe(true);
    // An owner acting as nobody still cannot start one.
    expect(isAllowed(imp, 'owner', 'POST')).toBe(false);
  });
});

describe('the permission registry agrees', () => {
  it('routes /api/auth/impersonate to its entry', () => {
    expect(permissionKeyFor('auth/impersonate')).toBe('auth/impersonate');
  });

  it('lets an operator start and stop an impersonation', () => {
    const perm = API_PERMISSIONS['auth/impersonate'];
    expect(isAllowed(perm, 'operator', 'POST')).toBe(true);
    // The return path must never be gated by the identity being impersonated —
    // the proxy resolves the role from the raw session cookie.
    expect(isAllowed(perm, 'operator', 'DELETE')).toBe(true);
    expect(isAllowed(perm, 'admin', 'POST')).toBe(true);
  });

  it('keeps every other role out at the proxy', () => {
    const perm = API_PERMISSIONS['auth/impersonate'];
    for (const role of ['owner', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] as UserRole[]) {
      expect(isAllowed(perm, role, 'POST'), `${role} must not reach the handler`).toBe(false);
    }
    expect(isAllowed(perm, null, 'POST')).toBe(false);
    // No GET handler exists.
    expect(isAllowed(perm, 'operator', 'GET')).toBe(false);
  });
});
