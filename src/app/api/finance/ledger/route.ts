// VIORA — Consolidated Ledger API (دفتر حسابات موحد)
//   GET /api/finance/ledger                       -> admin: company statement of account
//   GET /api/finance/ledger?ownerId=<id>          -> admin: a single owner's statement
//   GET /api/finance/ledger?scope=full            -> admin: company + per-owner breakdown
//   optional: &from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Admin + owner (matches ROUTE_ACCESS['/financial'] and API_PERMISSIONS
// 'finance/ledger': operators don't have a /financial entry at all).
// An owner ALWAYS gets their own statement regardless of query params —
// their `companyId` is permanently null (owners are never billed — see
// lib/api-permissions.ts COMPANY_MANAGERS), never the operating company that
// holds their transactions, and letting them pass an arbitrary `ownerId`
// would leak another owner's statement.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  getCompanyLedger,
  getOwnerLedger,
  getConsolidatedStatement,
} from '@/lib/finance/consolidated-ledger';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && scope.role !== 'owner') return fail('forbidden', 403);

    const url = new URL(req.url);
    const from = url.searchParams.get('from') ?? undefined;
    const to = url.searchParams.get('to') ?? undefined;

    if (!scope.isAdmin) {
      const ledger = await getOwnerLedger(scope.userId, { from, to });
      return ok(ledger);
    }

    const ownerId = url.searchParams.get('ownerId') ?? undefined;
    const wantFull = url.searchParams.get('scope') === 'full';
    const query = { from, to }; // admin sees across every company, unfiltered

    if (ownerId) {
      const ledger = await getOwnerLedger(ownerId, query);
      return ok(ledger);
    }
    if (wantFull) {
      const statement = await getConsolidatedStatement(query);
      return ok(statement);
    }
    const company = await getCompanyLedger(query);
    return ok(company);
  });
}
