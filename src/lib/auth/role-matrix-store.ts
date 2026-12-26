// VIORA — server-only loader for the DB-backed admin-role matrix (Phase 2).
//
// SERVER-ONLY: imports prisma, so this must never be reachable from a
// 'use client' component's import graph (unlike src/lib/admin-roles.ts, which
// stays framework-agnostic on purpose). Only proxy.ts and the
// /api/admin/role-permissions routes import this file.
//
// Keeps src/lib/admin-roles.ts's in-memory cache (getRoleMatrix/setRoleMatrix,
// globalThis-backed — see the comment there for why it MUST be globalThis and
// not a plain module variable) fresh from the `RolePermission` table:
//   • eager load on first import (fire-and-forget — the cache already starts
//     at DEFAULT_ADMIN_ROLE_MATRIX, so there is no gap while this resolves)
//   • forced refresh right after a successful write, so an edit takes effect
//     for the very next request in THIS process — including src/proxy.ts's
//     enforcement check, even though it runs in a separate compiled bundle
//     from the route handler that served the write, because the cache itself
//     lives on globalThis, which every bundle in one Node process shares
//   • a periodic safety-net refresh, so drift from another PROCESS (a second
//     deployment instance, or a direct DB edit) is bounded rather than
//     permanent
//
// Known limitation: in a multi-instance deployment, an edit is instant on the
// instance that served the PUT and eventually-consistent (within
// REFRESH_INTERVAL_MS) on the others — acceptable for an internal admin
// panel's permission table, not a hard security boundary the way row-level
// tenant scoping is.

import { prisma } from '@/lib/prisma';
import {
  ADMIN_ROLES,
  MODULE_KEYS,
  DEFAULT_ADMIN_ROLE_MATRIX,
  setRoleMatrix,
  type AdminAction,
  type RoleMatrix,
} from '@/lib/admin-roles';

const REFRESH_INTERVAL_MS = 60_000;

/** Build a full RoleMatrix from RolePermission rows, defaulting any missing
 *  (role, module) pair to No Access — fail-closed rather than silently
 *  falling back to the static default per-cell, which would make partial DB
 *  seeding a confusing hybrid state instead of an obvious "lock everything
 *  down until it's seeded properly". */
function matrixFromRows(rows: { role: string; module: string; actions: string[] }[]): RoleMatrix {
  const matrix = {} as RoleMatrix;
  for (const role of ADMIN_ROLES) {
    matrix[role] = {} as RoleMatrix[typeof role];
    for (const m of MODULE_KEYS) {
      matrix[role][m] = [];
    }
  }
  for (const row of rows) {
    if (!ADMIN_ROLES.includes(row.role as (typeof ADMIN_ROLES)[number])) continue;
    if (!MODULE_KEYS.includes(row.module as (typeof MODULE_KEYS)[number])) continue;
    matrix[row.role as (typeof ADMIN_ROLES)[number]][row.module as (typeof MODULE_KEYS)[number]] =
      row.actions as AdminAction[];
  }
  return matrix;
}

/** Reload the live matrix from the DB. Safe to call concurrently — the last
 *  write to setRoleMatrix() wins, which is fine for a cache. */
export async function refreshRoleMatrixCache(): Promise<void> {
  const rows = await prisma.rolePermission.findMany({
    select: { role: true, module: true, actions: true },
  });
  // An empty table (fresh DB never migrated with seed data, or a wiped
  // table) falls back to the static default rather than locking every team
  // role out of everything — matches the "seed data IS the fallback" design.
  setRoleMatrix(rows.length > 0 ? matrixFromRows(rows) : DEFAULT_ADMIN_ROLE_MATRIX);
}

// Module-global guards so Next.js dev-mode hot-reload (which re-executes this
// module on every edit) never stacks up duplicate intervals or duplicate
// eager loads across reloads.
declare global {
  // eslint-disable-next-line no-var
  var __vioraRoleMatrixRefreshStarted: boolean | undefined;
}

if (!globalThis.__vioraRoleMatrixRefreshStarted) {
  globalThis.__vioraRoleMatrixRefreshStarted = true;
  refreshRoleMatrixCache().catch((err) => {
    console.error('[role-matrix-store] initial load failed, staying on the default matrix:', err);
  });
  setInterval(() => {
    refreshRoleMatrixCache().catch((err) => {
      console.error('[role-matrix-store] periodic refresh failed:', err);
    });
  }, REFRESH_INTERVAL_MS).unref();
}
