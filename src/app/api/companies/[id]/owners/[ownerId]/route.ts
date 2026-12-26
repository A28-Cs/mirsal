// VIORA — Single partnered-owner detail API (company-scoped)
//   GET /api/companies/[id]/owners/[ownerId]
//
// Backs the "الملاك الشركاء" card's detail view (OwnerDetailModal). Unlike the
// sibling collection route (GET /api/companies/[id]/owners), this returns the
// owner's ACTUAL properties/units and the commission rule(s) that apply to
// them — not just aggregate counts/totals.
//
// Scoping mirrors the parent route exactly (same allowed() check), plus one
// extra step the parent doesn't need: the parent only ever lists owners it
// already discovered as belonging to this company, but this route accepts a
// client-supplied ownerId, so it must independently verify that owner
// actually belongs to THIS company before returning anything — same posture
// as the smart-locks scoping work (reject with 403, don't just filter
// silently, so a wrong id can't be used to probe another company's data).
//
// The financial figures (revenue/commission/expenses/netPayable/paidOut/
// balanceDue) are computed with the exact same computeBookingPayouts/
// ownerBalances engine as the parent route, just pre-filtered to this one
// owner's bookings, so they are GUARANTEED to match what the card already
// shows — never a second, possibly-diverging calculation.

import { prisma } from '@/lib/prisma';
import { mapUser, mapProperty, mapUnit, mapCommissionRule, mapBooking, mapTransaction, mapOwnerAccount } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { ownerBelongsToCompany } from '@/lib/auth/owner-membership';
import { computeBookingPayouts, ownerBalances, computeCommissions, isPayoutBooking } from '@/lib/finance/owner-payout';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; ownerId: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    const { id, ownerId } = await params;

    // Same authorization as the parent collection route.
    const allowed = scope.isAdmin || (scope.role === 'operator' && scope.companyId === id);
    if (!allowed) return fail('forbidden', 403);

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const user = await prisma.user.findUnique({ where: { id: ownerId } });
    if (!user) return fail('owner_not_found', 404);

    // Confirm this owner actually belongs to THIS company — same union rule
    // as the parent route (property owner of the company, staffed with role
    // 'owner' [legacy], or CREATED by this company via managedByCompanyId) —
    // before returning anything. A wrong/foreign ownerId is rejected
    // outright, not silently filtered down to empty lists.
    if (!(await ownerBelongsToCompany(user, id))) return fail('forbidden', 403);

    const [properties, pBookings, pRules, pAccounts] = await Promise.all([
      prisma.property.findMany({
        where: { companyId: id, ownerId },
        include: { units: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.booking.findMany({ where: { property: { companyId: id } } }),
      prisma.commissionRule.findMany({ where: { companyId: id } }),
      prisma.ownerAccount.findMany({ where: { companyId: id } }),
    ]);

    const allBookings = pBookings.map(mapBooking);
    const ownerBookings = allBookings.filter((b) => b.ownerId === ownerId);
    const bookingIds = ownerBookings.map((b) => b.id);
    const pTx = bookingIds.length
      ? await prisma.transaction.findMany({
          where: { type: 'expense', bookingId: { in: bookingIds } },
        })
      : [];
    const transactions = pTx.map(mapTransaction);
    const rules = pRules.map(mapCommissionRule);
    const accounts = pAccounts.map(mapOwnerAccount);

    const payouts = computeBookingPayouts({ bookings: ownerBookings, rules, transactions, accounts });
    const bal = ownerBalances(payouts).get(ownerId) ?? {
      ownerId, gross: 0, commission: 0, expenses: 0, netPayable: 0, paidOut: 0, balanceDue: 0, bookings: 0,
    };
    const unpaidAccountIds = accounts
      .filter((a) => a.ownerId === ownerId && !a.paidOut)
      .map((a) => a.id);

    // Commission-rule breakdown: reuse the exact same computeCommissions()
    // resolution used to produce bal.commission above, just grouped by rule
    // instead of summed, so the UI can show WHICH rule(s) produced that total.
    const eligibleBookings = ownerBookings.filter(isPayoutBooking);
    const computed = computeCommissions(eligibleBookings, rules);
    const byRule = new Map<string, {
      ruleId?: string; ruleName?: string; basis?: string; rate?: number;
      flatAmount?: number; fromRule: boolean; bookings: number; commissionTotal: number;
    }>();
    for (const c of computed) {
      const key = c.ruleId ?? '__none__';
      const rule = c.ruleId ? rules.find((r) => r.id === c.ruleId) : undefined;
      const entry = byRule.get(key) ?? {
        ruleId: c.ruleId,
        ruleName: c.ruleName,
        basis: rule?.basis,
        rate: rule?.basis === 'percentage' ? rule.rate : undefined,
        flatAmount: rule?.basis === 'flat' ? rule.flatAmount : undefined,
        fromRule: c.fromRule,
        bookings: 0,
        commissionTotal: 0,
      };
      entry.bookings += 1;
      entry.commissionTotal += c.commission;
      byRule.set(key, entry);
    }
    const applied = [...byRule.values()].sort((a, b) => b.commissionTotal - a.commissionTotal);
    const ownerRules = rules.filter((r) => r.ownerId === ownerId);

    return ok({
      owner: mapUser(user),
      finance: {
        revenue: bal.gross,
        commission: bal.commission,
        expenses: bal.expenses,
        netPayable: bal.netPayable,
        paidOut: bal.paidOut,
        balanceDue: bal.balanceDue,
        bookings: bal.bookings,
        unpaidAccountIds,
      },
      properties: properties.map((p) => ({
        ...mapProperty(p),
        units: p.units.map((u) => mapUnit(u)),
        unitCount: p.units.length,
      })),
      commissionRules: { ownerRules, applied },
    });
  });
}
