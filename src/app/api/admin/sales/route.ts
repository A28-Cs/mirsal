// VIORA — Employee sales attribution API
//   GET /api/admin/sales -> per-employee sales breakdown
//
// Visibility:
//   - Root admin / CEO + the finance team role → all employees
//   - Any other admin-team role → own row only (self-view)
//
// The proxy already enforces that only `admin` role can reach this path
// (api-permissions: admin/sales is ADMIN_ONLY; team roles pass through the
// reports module). Per-role isolation is applied here inside the handler.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { getEmployeeSalesReport } from '@/lib/reports/employee-sales';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    // The CEO and the finance role see all employees; every other team role
    // sees only its own row (self-view).
    const seeAll = !scope.adminRole || scope.adminRole === 'finance';

    const rows = await getEmployeeSalesReport(seeAll ? undefined : scope.userId);
    return ok(rows);
  });
}
