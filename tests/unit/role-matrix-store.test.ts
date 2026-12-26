// VIORA — the server-only DB loader for the admin-role matrix (Phase 2).
//
// Verifies refreshRoleMatrixCache() correctly rebuilds the live matrix from
// RolePermission rows (used by adminRoleCanRoute/adminRoleCanApi via
// getRoleMatrix()), fails closed on any (role, module) pair missing from the
// DB, and falls back to the static default when the table is empty.

import { describe, it, expect, beforeEach, vi } from 'vitest';

let rows: { role: string; module: string; actions: string[] }[] = [];

vi.mock('@/lib/prisma', () => ({
  prisma: {
    rolePermission: {
      findMany: vi.fn(async () => rows),
    },
  },
}));

import { refreshRoleMatrixCache } from '@/lib/auth/role-matrix-store';
import {
  ADMIN_ROLES,
  MODULE_KEYS,
  DEFAULT_ADMIN_ROLE_MATRIX,
  getRoleMatrix,
  setRoleMatrix,
} from '@/lib/admin-roles';

describe('refreshRoleMatrixCache', () => {
  beforeEach(() => {
    rows = [];
    // Every test starts from a known state — the eager top-level refresh
    // this module triggers on import may have already run once with
    // whatever `rows` held at that time.
    setRoleMatrix(DEFAULT_ADMIN_ROLE_MATRIX);
  });

  it('rebuilds the full matrix from RolePermission rows', async () => {
    rows = ADMIN_ROLES.flatMap((role) =>
      MODULE_KEYS.map((m) => ({ role, module: m, actions: DEFAULT_ADMIN_ROLE_MATRIX[role][m] })),
    );
    // Prove it's actually reading the DB, not just re-affirming the default:
    // mutate one cell in the seed rows before refreshing.
    const cell = rows.find((r) => r.role === 'marketing' && r.module === 'financial')!;
    cell.actions = ['view'];

    await refreshRoleMatrixCache();

    expect(getRoleMatrix().marketing.financial).toEqual(['view']);
    // Every other cell still matches the default — a targeted DB edit didn't
    // corrupt the rest of the matrix.
    expect(getRoleMatrix().finance.financial).toEqual(DEFAULT_ADMIN_ROLE_MATRIX.finance.financial);
  });

  it('defaults any (role, module) pair missing from the DB to No Access — fails closed', async () => {
    // Only ONE row in the whole table (a partially-seeded/mid-migration DB).
    rows = [{ role: 'tech', module: 'settings', actions: ['view', 'create', 'edit', 'delete'] }];

    await refreshRoleMatrixCache();

    const matrix = getRoleMatrix();
    expect(matrix.tech.settings).toEqual(['view', 'create', 'edit', 'delete']);
    // Every other cell — including tech's OWN other modules — is locked down,
    // not silently inherited from the static default.
    expect(matrix.tech.channels).toEqual([]);
    expect(matrix.finance.financial).toEqual([]);
  });

  it('falls back to the static default when the table is empty, instead of locking everyone out', async () => {
    rows = [];
    await refreshRoleMatrixCache();
    expect(getRoleMatrix()).toEqual(DEFAULT_ADMIN_ROLE_MATRIX);
  });

  it('ignores rows with an unknown role or module (defensive against drift)', async () => {
    rows = [
      { role: 'not-a-real-role', module: 'financial', actions: ['view'] },
      { role: 'tech', module: 'not-a-real-module', actions: ['view'] },
      { role: 'tech', module: 'channels', actions: ['view'] },
    ];
    await refreshRoleMatrixCache();
    expect(getRoleMatrix().tech.channels).toEqual(['view']);
    // No throw, no stray keys — matrix shape stays exactly the 8×22 grid.
    expect(Object.keys(getRoleMatrix()).sort()).toEqual([...ADMIN_ROLES].sort());
    expect(Object.keys(getRoleMatrix().tech).sort()).toEqual([...MODULE_KEYS].sort());
  });
});
