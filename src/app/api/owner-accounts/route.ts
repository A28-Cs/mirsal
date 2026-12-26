// VIORA — Owner accounts (payout ledger) API
//   GET  /api/owner-accounts            -> list ledger rows (company-scoped)
//   POST /api/owner-accounts/recompute  (see ?action=recompute) -> (re)build the
//        ledger from current bookings + commission rules + expense transactions.
//
// The ledger links each revenue booking to its owner with the engine-computed
// commission and net payable, so "balance due / owner payable" is auditable.

import { prisma } from '@/lib/prisma';
import { mapCommissionRule, mapOwnerAccount, mapBooking, mapTransaction } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope, relationPropertyWhere } from '@/lib/auth/scope';
import { computeBookingPayouts } from '@/lib/finance/owner-payout';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

function canManage(role: string): boolean {
  return role === 'admin' || role === 'operator';
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    // Only 'owner' (+ admin) ever reaches this route (api-permissions.ts
    // gates read to ['owner']). Pre-existing bug fixed here: the old
    // `{ companyId: scope.companyId }` used an OWNER's own unrelated
    // billing-shell companyId (see lib/auth/scope.ts) to scope
    // OwnerAccount.companyId (the OPERATING company) — always zero rows.
    // Scoped by `ownerId` instead.
    const where: Prisma.OwnerAccountWhereInput = scope.isAdmin ? {} : { ownerId: scope.userId };

    const rows = await prisma.ownerAccount.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapOwnerAccount));
  });
}

/**
 * Recompute the payout ledger. Idempotent: upserts one OwnerAccount per
 * payout-eligible booking, refreshing gross/commission/expenses/netPayable
 * while PRESERVING the existing paid/unpaid flag. Admin/operator only.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const url = new URL(req.url);
    if (url.searchParams.get('action') !== 'recompute') {
      return fail('unsupported_action');
    }

    // Company scope for the source rows (admins compute across all tenants).
    // Bookings/transactions carry no companyId themselves — tenant isolation is
    // derived through the owning Property relation.
    const companyFilter = scope.isAdmin ? {} : { companyId: scope.companyId ?? '__none__' };
    const bookingWhere = (relationPropertyWhere(scope) ?? {}) as Prisma.BookingWhereInput;
    const txWhere: Prisma.TransactionWhereInput = scope.isAdmin
      ? { type: 'expense' }
      : { type: 'expense', ...(relationPropertyWhere(scope) as Prisma.TransactionWhereInput) };

    const [pBookings, pRules, pTx, pAccounts] = await Promise.all([
      prisma.booking.findMany({ where: bookingWhere, include: { property: true } }),
      prisma.commissionRule.findMany({ where: companyFilter as Prisma.CommissionRuleWhereInput }),
      prisma.transaction.findMany({ where: txWhere }),
      prisma.ownerAccount.findMany({ where: companyFilter as Prisma.OwnerAccountWhereInput }),
    ]);

    const bookings = pBookings.map(mapBooking);
    const rules = pRules.map(mapCommissionRule);
    const transactions = pTx.map(mapTransaction);
    const accounts = pAccounts.map(mapOwnerAccount);

    const payouts = computeBookingPayouts({ bookings, rules, transactions, accounts });

    // Upsert each payout row (keyed by unique bookingId). A booking's tenant is
    // its property's companyId (bookings have no companyId column).
    const bookingCompany = new Map(pBookings.map((b) => [b.id, b.property?.companyId ?? null]));
    for (const p of payouts) {
      await prisma.ownerAccount.upsert({
        where: { bookingId: p.bookingId },
        update: {
          ownerId: p.ownerId,
          propertyId: p.propertyId,
          grossAmount: p.gross,
          commission: p.commission,
          expenses: p.expenses,
          netPayable: p.netPayable,
          ruleId: p.commissionRuleId ?? null,
          // paidOut intentionally NOT touched here (preserve settlement state).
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
          companyId: bookingCompany.get(p.bookingId) ?? null,
        },
      });
    }

    const where: Prisma.OwnerAccountWhereInput = scope.isAdmin
      ? {}
      : { companyId: scope.companyId ?? '__none__' };
    const rows = await prisma.ownerAccount.findMany({ where, orderBy: { createdAt: 'desc' } });
    return ok(rows.map(mapOwnerAccount));
  });
}
