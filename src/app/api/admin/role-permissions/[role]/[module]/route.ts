// VIORA — edit one (role, module) cell of the admin-team matrix (Phase 2)
//   PUT /api/admin/role-permissions/:role/:module   { actions: AdminAction[] }
//
// Root-admin / CEO only (same fail-closed posture as GET .../role-permissions
// — this key is unmapped in every MODULE_APIS list, so the proxy already
// denies every admin-team caller; scope.adminRole is checked again here for
// defense in depth).
//
// The CEO is NEVER subject to this matrix (adminRole = null always bypasses
// isAllowed()/canAccessRoute() before it is consulted — see api-permissions.ts
// isAllowed and route-permissions.ts canAccessRoute), so there is no
// self-lockout risk in emptying a cell down to No Access, including
// `settings` or `users`.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { refreshRoleMatrixCache } from '@/lib/auth/role-matrix-store';
import {
  ADMIN_ROLES,
  MODULE_KEYS,
  ADMIN_ACTIONS,
  type AdminAction,
  type ModuleKey,
} from '@/lib/admin-roles';
import type { AdminRole } from '@/types';

export const dynamic = 'force-dynamic';

function isAdminRole(v: string): v is AdminRole {
  return (ADMIN_ROLES as string[]).includes(v);
}
function isModuleKey(v: string): v is ModuleKey {
  return (MODULE_KEYS as readonly string[]).includes(v);
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ role: string; module: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin || scope.adminRole) return fail('forbidden', 403);

    const { role, module } = await params;
    if (!isAdminRole(role)) return fail('unknown_role', 400);
    if (!isModuleKey(module)) return fail('unknown_module', 400);

    const body = await parseBody<{ actions?: unknown }>(req);
    if (!body || !Array.isArray(body.actions)) return fail('invalid_body', 400);

    const actions = [...new Set(body.actions)] as AdminAction[];
    const bad = actions.filter((a) => !(ADMIN_ACTIONS as string[]).includes(a));
    if (bad.length > 0) return fail('invalid_actions', 400, { bad });

    // Same invariant tests/unit/admin-roles.test.ts pins for the static
    // matrix: any write implies view — a role that can create/edit/delete in
    // a module can always see it. Keeps the DB-backed matrix from drifting
    // into a shape the code's own tests would reject.
    const hasWrite = actions.some((a) => a !== 'view');
    if (hasWrite && !actions.includes('view')) return fail('write_without_view', 400);

    const saved = await prisma.rolePermission.upsert({
      where: { role_module: { role, module } },
      update: { actions },
      create: { role, module, actions },
    });

    // Take effect immediately in THIS process rather than waiting for the
    // periodic safety-net refresh (role-matrix-store.ts).
    await refreshRoleMatrixCache();

    return ok({ role: saved.role, module: saved.module, actions: saved.actions });
  });
}
