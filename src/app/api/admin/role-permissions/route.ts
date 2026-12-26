// VIORA — admin-team role matrix API (Phase 2, 2026-08-24)
//   GET /api/admin/role-permissions -> the full 8-role x 22-module matrix
//
// Root-admin / CEO only. The proxy already fails this closed for admin-team
// callers (this key is deliberately absent from every MODULE_APIS list in
// lib/admin-roles.ts, so adminRoleCanApi() denies everyone but root); the
// scope.adminRole check here is defense in depth, matching the pattern in
// PATCH /api/users/[id] (canManageAdminUsers).

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { ADMIN_ROLES, MODULE_KEYS, getRoleMatrix } from '@/lib/admin-roles';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin || scope.adminRole) return fail('forbidden', 403);

    const matrix = getRoleMatrix();
    return ok({ roles: ADMIN_ROLES, modules: MODULE_KEYS, matrix });
  });
}
