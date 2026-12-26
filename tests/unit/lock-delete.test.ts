// VIORA — DELETE /api/locks/[id]
//
// The only way to replace a misconfigured lock (wrong/missing TTLock lockId,
// wrong provider, ...) — a unit may only ever hold one lock (unitId is
// @unique). Deleting must best-effort revoke any still-active codes on the
// real device first, but a revoke failure must NEVER block the deletion —
// the single most common reason to delete a lock is exactly that it has no
// working vendor link (ttlock_missing_lockId), in which case revoking was
// never going to succeed anyway.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { smartLockFindFirst, smartLockDelete } = vi.hoisted(() => ({
  smartLockFindFirst: vi.fn(),
  smartLockDelete: vi.fn(async () => ({ id: 'lock-1' })),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    smartLock: { findFirst: smartLockFindFirst, delete: smartLockDelete },
  },
}));

vi.mock('@/lib/auth/scope', () => ({
  getRequestScope: vi.fn(async () => ({
    userId: 'u1',
    role: 'admin',
    companyId: null,
    isAdmin: true,
    adminRole: null,
    isExecutor: false,
    isSupervisor: false,
  })),
  mergeWhere: (base: Record<string, unknown>, tenant: unknown) =>
    tenant ? { AND: [base, tenant] } : base,
  smartLockWhere: () => undefined, // admin: no filter
}));

const { revokeCode, readStatus } = vi.hoisted(() => ({
  revokeCode: vi.fn(async () => undefined),
  readStatus: vi.fn(async () => ({ battery: 90, online: true })),
}));

vi.mock('@/lib/locks/provider', () => ({
  resolveLockProvider: vi.fn(async () => ({
    name: 'ttlock',
    live: true,
    revokeCode,
    readStatus,
  })),
}));

vi.mock('@/lib/data/mappers', () => ({
  mapSmartLock: (l: unknown) => l,
}));

import { DELETE } from '@/app/api/locks/[id]/route';

function del(id: string) {
  return DELETE(new Request(`http://localhost/api/locks/${id}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  smartLockFindFirst.mockReset();
  smartLockDelete.mockClear();
  revokeCode.mockClear().mockResolvedValue(undefined);
});

describe('DELETE /api/locks/[id]', () => {
  it('deletes a lock with no active codes — no revoke attempted', async () => {
    smartLockFindFirst.mockResolvedValue({ id: 'lock-1', accessCodes: [] });

    const res = await del('lock-1');
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({ deleted: true });
    expect(revokeCode).not.toHaveBeenCalled();
    expect(smartLockDelete).toHaveBeenCalledWith({ where: { id: 'lock-1' } });
  });

  it('revokes each active code on the device before deleting', async () => {
    smartLockFindFirst.mockResolvedValue({
      id: 'lock-1',
      accessCodes: [
        { id: 'c1', code: '1234', externalCodeId: 'ext-1' },
        { id: 'c2', code: '5678', externalCodeId: null },
      ],
    });

    const res = await del('lock-1');
    expect(res.status).toBe(200);
    expect(revokeCode).toHaveBeenCalledTimes(2);
    expect(revokeCode).toHaveBeenCalledWith('ext-1', '1234');
    expect(revokeCode).toHaveBeenCalledWith(undefined, '5678');
    expect(smartLockDelete).toHaveBeenCalledTimes(1);
  });

  it('still deletes the lock even when revoking fails (e.g. ttlock_missing_lockId) — the whole point of this endpoint', async () => {
    smartLockFindFirst.mockResolvedValue({
      id: 'lock-1',
      accessCodes: [{ id: 'c1', code: '1234', externalCodeId: null }],
    });
    revokeCode.mockRejectedValue(new Error('ttlock_missing_lockId'));

    const res = await del('lock-1');
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({ deleted: true });
    expect(smartLockDelete).toHaveBeenCalledTimes(1);
  });

  it('404s and never deletes when the lock is not found (or out of scope)', async () => {
    smartLockFindFirst.mockResolvedValue(null);

    const res = await del('nope');
    expect(res.status).toBe(404);
    expect(smartLockDelete).not.toHaveBeenCalled();
    expect(revokeCode).not.toHaveBeenCalled();
  });
});
