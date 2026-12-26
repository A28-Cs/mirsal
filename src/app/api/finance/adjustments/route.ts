// VIORA — Adjustments & corrective entries API
//   GET  /api/finance/adjustments        -> list adjustment/corrective rows
//   POST /api/finance/adjustments        -> record an adjustment
//   POST /api/finance/adjustments?type=corrective -> record a corrective entry
//
// Admin/operator only. Company-scoped for non-admins.

import { prisma } from '@/lib/prisma';
import { mapTransaction } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { recordAdjustment, recordCorrectiveEntry } from '@/lib/finance/adjustments';
import type { Prisma } from '@prisma/client';
import type { PartyType } from '@/types';

export const dynamic = 'force-dynamic';

function canManage(role: string): boolean {
  return role === 'admin' || role === 'operator';
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    // Admin: everything. Operator: its company's rows. OWNER: an owner's
    // companyId is their billing shell (never a ledger tenant key) — that
    // used to make this silently return zero rows; they now get exactly the
    // adjustment/corrective rows written AGAINST THEM (counterparty owner =
    // their userId or their legacy ownerId column), matching how the owner
    // ledger/statement attributes entries.
    const tenantClause: Prisma.TransactionWhereInput = scope.isAdmin
      ? {}
      : scope.role === 'owner'
        ? {
            OR: [
              { counterpartyType: 'owner', counterpartyId: scope.userId },
              { ownerId: scope.userId },
            ],
          }
        : { companyId: scope.companyId ?? '__none__' };
    const where: Prisma.TransactionWhereInput = {
      type: { in: ['adjustment', 'corrective_entry'] },
      ...tenantClause,
    };
    const rows = await prisma.transaction.findMany({
      where,
      orderBy: { date: 'desc' },
      take: 500,
    });
    return ok(rows.map(mapTransaction));
  });
}

interface AdjustmentBody {
  amount: number;
  description: string;
  category?: string;
  notes?: string;
  date?: string;
  ownerId?: string;
  propertyId?: string;
  unitId?: string;
  bookingId?: string;
  // corrective-only
  reversesId?: string;
  // Charge the administrative fee on this adjustment (default true — see
  // lib/finance/adjustments.ts's RecordAdjustmentInput). Ignored on a corrective.
  chargeAdminFee?: boolean;
  counterpartyType?: PartyType;
  counterpartyId?: string;
  counterpartyName?: string;
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const body = await parseBody<AdjustmentBody>(req);
    if (!body) return fail('invalid_body');

    const url = new URL(req.url);
    const isCorrective =
      url.searchParams.get('type') === 'corrective' || Boolean(body.reversesId);

    // Non-admins are pinned to their own company scope.
    const companyId = scope.isAdmin ? undefined : scope.companyId ?? null;

    try {
      if (isCorrective) {
        if (!body.reversesId) return fail('reversesId is required for a corrective entry');
        const result = await recordCorrectiveEntry({
          reversesId: body.reversesId,
          amount: body.amount,
          description: body.description,
          category: body.category,
          notes: body.notes,
          date: body.date ? new Date(body.date) : undefined,
        });
        return ok(result, { status: 201 });
      }

      const tx = await recordAdjustment({
        amount: body.amount,
        description: body.description,
        category: body.category,
        notes: body.notes,
        date: body.date ? new Date(body.date) : undefined,
        companyId,
        ownerId: body.ownerId,
        propertyId: body.propertyId,
        unitId: body.unitId,
        bookingId: body.bookingId,
        chargeAdminFee: body.chargeAdminFee,
        counterpartyType: body.counterpartyType,
        counterpartyId: body.counterpartyId,
        counterpartyName: body.counterpartyName,
      });
      return ok(tx, { status: 201 });
    } catch (e) {
      return fail(e instanceof Error ? e.message : 'record_failed', 422);
    }
  });
}
