// VIORA — Current Accounts API (الحسابات الجارية)
//   GET /api/finance/party-accounts                    -> admin: company-wide, every party
//   GET /api/finance/party-accounts?partyType=owner    -> admin: only owner-type parties
//   optional: &from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Admin + owner (matches ROUTE_ACCESS['/party-accounts'] and API_PERMISSIONS
// 'finance/party-accounts': operators don't have a /party-accounts entry).
// An owner ALWAYS gets ONLY their own row regardless of query params — same
// reasoning as finance/ledger/route.ts: their `companyId` is an unrelated
// personal billing shell, not the operating company that holds their
// transactions, and letting them pass an arbitrary partyType/partyId would
// leak another party's balance.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { getPartyAccounts } from '@/lib/finance/party-accounts';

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
      const result = await getPartyAccounts({ from, to });
      const own = result.parties.filter((p) => p.partyType === 'owner' && p.partyId === scope.userId);
      return ok({
        parties: own,
        totals: {
          totalCredit: own.reduce((s, p) => s + p.credit, 0),
          totalDebit: own.reduce((s, p) => s + p.debit, 0),
          net: own.reduce((s, p) => s + p.net, 0),
          totalAdminFees: own.reduce((s, p) => s + p.adminFees, 0),
          partyCount: own.length,
          entryCount: own.reduce((s, p) => s + p.entryCount, 0),
        },
        from,
        to,
        generatedAt: result.generatedAt,
      });
    }

    const partyTypeParam = url.searchParams.get('partyType');
    const partyType =
      partyTypeParam === 'owner' ||
      partyTypeParam === 'company' ||
      partyTypeParam === 'vendor' ||
      partyTypeParam === 'guest' ||
      partyTypeParam === 'staff' ||
      partyTypeParam === 'unassigned'
        ? partyTypeParam
        : undefined;

    // Admin sees across every company, unfiltered by companyId (matches
    // finance/ledger's admin path).
    const result = await getPartyAccounts({ from, to, partyType });
    return ok(result);
  });
}
