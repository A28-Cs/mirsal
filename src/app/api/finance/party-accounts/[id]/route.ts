// VIORA — Current Accounts drill-down (single party ledger)
//   GET /api/finance/party-accounts/:id?type=owner&from=&to=
//
// `:id` is the party id (e.g. an ownerId, a companyId, or the sentinel
// UNASSIGNED_PARTY_ID for "غير محدد"); `type` selects which PartyType bucket
// it belongs to. Admin + owner (owner is pinned to their own id — see
// finance/party-accounts/route.ts for why).

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { getPartyLedger } from '@/lib/finance/party-accounts';
import type { PartyType } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_PARTY_TYPES: PartyType[] = ['owner', 'company', 'vendor', 'guest', 'staff', 'unassigned'];

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && scope.role !== 'owner') return fail('forbidden', 403);

    const { id } = await params;
    const url = new URL(req.url);
    const from = url.searchParams.get('from') ?? undefined;
    const to = url.searchParams.get('to') ?? undefined;
    const typeParam = url.searchParams.get('type');
    const partyType: PartyType = VALID_PARTY_TYPES.includes(typeParam as PartyType)
      ? (typeParam as PartyType)
      : 'owner';

    // An owner may only ever open their own drill-down.
    if (!scope.isAdmin) {
      if (partyType !== 'owner' || id !== scope.userId) return fail('forbidden', 403);
      const ledger = await getPartyLedger('owner', scope.userId, { from, to });
      return ok(ledger);
    }

    const ledger = await getPartyLedger(partyType, id, { from, to });
    return ok(ledger);
  });
}
