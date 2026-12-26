// VIORA — Company owners API (admin)
//   GET /api/companies/[id]/owners
//
// "Owners partnered with this company" = the union of:
//   1. distinct owners of properties where property.companyId === this company
//   2. legacy users staffed to this company with role 'owner' (the old Staff
//      tab used to allow 'owner' for operator-type companies; those rows keep
//      working, but rolesForCompanyType() no longer offers the role)
//   3. owners CREATED by this company (User.managedByCompanyId === id) — the
//      operator-exclusive creation flow (POST /api/users) — so a freshly
//      added owner appears here immediately, before any property links them.
//
// Payments are computed with the same automated commission/payout engine used
// by POST /api/owner-accounts (recompute) and the /owners page, scoped down
// to this company's bookings so numbers never leak across tenants:
//   - bookings        : booking.property.companyId === id
//   - commissionRules : rule.companyId === id (companyId=null rules are
//                        legacy/global — not applicable to a specific tenant,
//                        same convention as GET /api/commission-rules)
//   - transactions    : expense rows tied to those bookings
//
// Unlike a pure read, this endpoint also UPSERTS the OwnerAccount ledger rows
// for this company's payout-eligible bookings (same upsert POST
// /api/owner-accounts?action=recompute performs, preserving any existing
// paidOut flag) before reading them back. This keeps the ledger rows that
// back the "تسوية" (settle) button's `settleAccountIds` always in sync — a
// company whose bookings were never manually recomputed would otherwise have
// no persisted ledger rows to flag paid, so settling would move money via a
// Transfer/Transaction but leave "المستحق" on the card unchanged.
//
// Admin-only, same as the sibling staff/properties/report tabs.

import { prisma } from '@/lib/prisma';
import { mapUser, mapBooking, mapTransaction, mapCommissionRule, mapOwnerAccount } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { computeBookingPayouts, ownerBalances } from '@/lib/finance/owner-payout';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    const { id } = await params;
    // Admin may open any company (the /clients directory); an operator may
    // open only its OWN company (its dashboard's "الملاك الشركاء" section).
    const allowed = scope.isAdmin || (scope.role === 'operator' && scope.companyId === id);
    if (!allowed) return fail('forbidden', 403);

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const properties = await prisma.property.findMany({
      where: { companyId: id },
      select: { id: true, ownerId: true },
    });
    const propertyIds = properties.map((p) => p.id);

    const [staffedOwners, units, pBookings, pRules, pAccountsBefore] = await Promise.all([
      // Sources 2 + 3 of the union in the header comment: legacy staff-tab
      // owners (companyId) and owners this company created
      // (managedByCompanyId).
      prisma.user.findMany({
        where: {
          role: 'owner',
          OR: [{ companyId: id }, { managedByCompanyId: id }],
        },
      }),
      prisma.unit.findMany({
        where: { propertyId: { in: propertyIds } },
        select: { id: true, propertyId: true },
      }),
      prisma.booking.findMany({ where: { property: { companyId: id } } }),
      prisma.commissionRule.findMany({ where: { companyId: id } }),
      prisma.ownerAccount.findMany({ where: { companyId: id } }),
    ]);

    const bookings = pBookings.map(mapBooking);
    const bookingIds = bookings.map((b) => b.id);
    const pTx = bookingIds.length
      ? await prisma.transaction.findMany({
          where: { type: 'expense', bookingId: { in: bookingIds } },
        })
      : [];
    const transactions = pTx.map(mapTransaction);
    const rules = pRules.map(mapCommissionRule);
    const accountsBefore = pAccountsBefore.map(mapOwnerAccount);

    const payouts = computeBookingPayouts({ bookings, rules, transactions, accounts: accountsBefore });

    // Sync the ledger: upsert one OwnerAccount row per payout-eligible
    // booking (companyId is always `id` here — bookings are already scoped to
    // this company). paidOut/paidAt are intentionally NOT touched on update,
    // same as the recompute POST.
    if (payouts.length) {
      await Promise.all(
        payouts.map((p) =>
          prisma.ownerAccount.upsert({
            where: { bookingId: p.bookingId },
            update: {
              ownerId: p.ownerId,
              propertyId: p.propertyId,
              grossAmount: p.gross,
              commission: p.commission,
              expenses: p.expenses,
              netPayable: p.netPayable,
              ruleId: p.commissionRuleId ?? null,
            },
            create: {
              ownerId: p.ownerId,
              bookingId: p.bookingId,
              propertyId: p.propertyId,
              grossAmount: p.gross,
              commission: p.commission,
              expenses: p.expenses,
              netPayable: p.netPayable,
              ruleId: p.commissionRuleId ?? null,
              companyId: id,
            },
          }),
        ),
      );
    }

    const pAccountsAfter = await prisma.ownerAccount.findMany({ where: { companyId: id } });
    const accounts = pAccountsAfter.map(mapOwnerAccount);
    const balances = ownerBalances(computeBookingPayouts({ bookings, rules, transactions, accounts }));

    // Union: property owners (of this company's properties) + staffed owners.
    const ownerIds = new Set<string>();
    for (const p of properties) if (p.ownerId) ownerIds.add(p.ownerId);
    for (const u of staffedOwners) ownerIds.add(u.id);

    const staffedById = new Map(staffedOwners.map((u) => [u.id, u]));
    const missingIds = [...ownerIds].filter((oid) => !staffedById.has(oid));
    const extraOwners = missingIds.length
      ? await prisma.user.findMany({ where: { id: { in: missingIds } } })
      : [];
    const usersById = new Map([...staffedOwners, ...extraOwners].map((u) => [u.id, u]));

    const owners = [...ownerIds]
      .map((ownerId) => usersById.get(ownerId))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((user) => {
        const ownerProps = properties.filter((p) => p.ownerId === user.id);
        const ownerPropIds = new Set(ownerProps.map((p) => p.id));
        const unitCount = units.filter((u) => ownerPropIds.has(u.propertyId)).length;
        const bal = balances.get(user.id);
        // The exact ledger rows the "تسوية" (settle) button should flag paid —
        // passed back as POST /api/transfers's settleAccountIds so a
        // settlement actually clears "المستحق" on this card, not just moves
        // money via an unrelated Transfer/Transaction.
        const unpaidAccountIds = pAccountsAfter
          .filter((a) => a.ownerId === user.id && !a.paidOut)
          .map((a) => a.id);
        return {
          owner: mapUser(user),
          propertyCount: ownerProps.length,
          unitCount,
          revenue: bal?.gross ?? 0,
          commission: bal?.commission ?? 0,
          expenses: bal?.expenses ?? 0,
          netPayable: bal?.netPayable ?? 0,
          paidOut: bal?.paidOut ?? 0,
          balanceDue: bal?.balanceDue ?? 0,
          unpaidAccountIds,
        };
      })
      .sort((a, b) => b.balanceDue - a.balanceDue || a.owner.name.localeCompare(b.owner.name));

    return ok({ owners });
  });
}
