// VIORA — GET/PUT /api/admin/role-permissions (Phase 2 matrix editor)
//
// Root-admin-only surface: the proxy already fails this closed for any
// admin-team caller (the key is unmapped in every MODULE_APIS list — see
// tests/unit/admin-roles.test.ts "high-risk decisions"). These tests cover
// the HANDLER's own defense-in-depth check plus the PUT route's validation
// and its refresh-the-cache-immediately behaviour.

import { describe, it, expect, vi, beforeEach } from 'vitest';

interface ScopeLike {
  userId: string;
  role: string;
  companyId: string | null;
  isAdmin: boolean;
  adminRole: string | null;
  isExecutor: boolean;
  isSupervisor: boolean;
}
interface RolePermissionRow {
  role: string;
  module: string;
  actions: string[];
}

const { scopeMock } = vi.hoisted(() => ({
  scopeMock: vi.fn<() => Promise<ScopeLike | null>>(async () => ({
    userId: 'ceo-1', role: 'admin', companyId: null, isAdmin: true,
    adminRole: null, isExecutor: false, isSupervisor: false,
  })),
}));
vi.mock('@/lib/auth/scope', () => ({ getRequestScope: scopeMock }));

const { upsertMock, findManyMock } = vi.hoisted(() => ({
  upsertMock: vi.fn<(args: { create: RolePermissionRow; update: { actions: string[] } }) => Promise<RolePermissionRow>>(
    async ({ create, update }) => ({
      role: 'marketing', module: 'financial', actions: update?.actions ?? create.actions,
    }),
  ),
  findManyMock: vi.fn<() => Promise<RolePermissionRow[]>>(async () => []),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { rolePermission: { upsert: upsertMock, findMany: findManyMock } },
}));

import { GET } from '@/app/api/admin/role-permissions/route';
import { PUT } from '@/app/api/admin/role-permissions/[role]/[module]/route';
import { DEFAULT_ADMIN_ROLE_MATRIX, setRoleMatrix } from '@/lib/admin-roles';

function putReq(body: unknown) {
  return new Request('http://localhost/api/admin/role-permissions/marketing/financial', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  setRoleMatrix(DEFAULT_ADMIN_ROLE_MATRIX);
  scopeMock.mockClear();
  upsertMock.mockClear();
  findManyMock.mockClear();
  scopeMock.mockResolvedValue({
    userId: 'ceo-1', role: 'admin', companyId: null, isAdmin: true,
    adminRole: null, isExecutor: false, isSupervisor: false,
  });
});

describe('GET /api/admin/role-permissions', () => {
  it('returns the full matrix for the root admin', async () => {
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.roles).toContain('finance');
    expect(body.data.modules).toContain('financial');
    expect(body.data.matrix.finance.financial).toEqual(['view', 'create', 'edit', 'delete']);
  });

  it('403s an admin-team caller (defense in depth beyond the proxy)', async () => {
    scopeMock.mockResolvedValue({
      userId: 'u2', role: 'admin', companyId: null, isAdmin: true,
      adminRole: 'finance', isExecutor: false, isSupervisor: false,
    });
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('403s a non-admin caller', async () => {
    scopeMock.mockResolvedValue({
      userId: 'u3', role: 'operator', companyId: 'c1', isAdmin: false,
      adminRole: null, isExecutor: false, isSupervisor: false,
    });
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('401s an unauthenticated caller', async () => {
    scopeMock.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/admin/role-permissions/[role]/[module]', () => {
  const call = (body: unknown) =>
    PUT(putReq(body), { params: Promise.resolve({ role: 'marketing', module: 'financial' }) });

  it('upserts the cell and refreshes the live cache so the change is immediate', async () => {
    findManyMock.mockResolvedValue([{ role: 'marketing', module: 'financial', actions: ['view'] }]);

    const res = await call({ actions: ['view'] });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({ role: 'marketing', module: 'financial', actions: ['view'] });
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { role_module: { role: 'marketing', module: 'financial' } } }),
    );
    // refreshRoleMatrixCache() was called — findMany ran at least once after the write.
    expect(findManyMock).toHaveBeenCalled();
  });

  it('rejects an unknown role', async () => {
    const res = await PUT(putReq({ actions: ['view'] }), {
      params: Promise.resolve({ role: 'ceo-shadow', module: 'financial' }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('unknown_role');
  });

  it('rejects an unknown module', async () => {
    const res = await PUT(putReq({ actions: ['view'] }), {
      params: Promise.resolve({ role: 'marketing', module: 'nonexistent' }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('unknown_module');
  });

  it('rejects a body with no actions array', async () => {
    const res = await call({});
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_body');
  });

  it('rejects an unrecognised action string', async () => {
    const res = await call({ actions: ['view', 'approve'] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_actions');
  });

  it('rejects a write grant without view — the same invariant the static matrix is pinned to', async () => {
    const res = await call({ actions: ['edit'] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('write_without_view');
  });

  it('allows clearing a cell to No Access entirely', async () => {
    findManyMock.mockResolvedValue([{ role: 'marketing', module: 'financial', actions: [] }]);
    upsertMock.mockResolvedValueOnce({ role: 'marketing', module: 'financial', actions: [] });
    const res = await call({ actions: [] });
    expect(res.status).toBe(200);
  });

  it('403s an admin-team caller even though the proxy would already deny it (defense in depth)', async () => {
    scopeMock.mockResolvedValue({
      userId: 'u2', role: 'admin', companyId: null, isAdmin: true,
      adminRole: 'tech', isExecutor: false, isSupervisor: false,
    });
    const res = await call({ actions: ['view'] });
    expect(res.status).toBe(403);
    expect(upsertMock).not.toHaveBeenCalled();
  });
});
