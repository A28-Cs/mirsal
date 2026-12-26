// VIORA — approved executor company ids for the calling operator
//   GET /api/company-partnerships/approved-executor-ids?type=cleaning|maintenance
//
// Thin wrapper around getApprovedExecutorCompanyIds() for the web/mobile
// task-creation and assignment pickers (AddTaskModal, AddMaintenanceModal,
// AssignTaskModal, and their mobile tasks_screen.dart equivalent) — they
// already have a flat users list with each user's `companyId` attached, and
// just need to know which of those companies are approved partners for the
// selected task type.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { getApprovedExecutorCompanyIds, isExecutorTaskType } from '@/lib/partnerships';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.companyId) return ok([]);

    const url = new URL(req.url);
    const type = url.searchParams.get('type');
    if (!type || !isExecutorTaskType(type)) return fail('invalid_type');

    const ids = await getApprovedExecutorCompanyIds(scope.companyId, type);
    return ok(ids);
  });
}
