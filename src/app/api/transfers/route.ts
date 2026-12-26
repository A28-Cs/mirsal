// VIORA — Transfers & owner settlements API
//   GET   /api/transfers?type=&status=  -> list transfers
//   POST  /api/transfers        body.type='internal'         -> internal transfer
//   POST  /api/transfers        body.type='owner_settlement'  -> owner settlement
//   PATCH /api/transfers        { id }  -> mark a pending transfer completed
//
// Admin/operator write; owner + operator read (an owner reads their own
// settlement history). Company/owner-scoped for non-admins.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  recordInternalTransfer,
  recordOwnerSettlement,
  completeTransfer,
  listTransfers,
} from '@/lib/finance/transfers';
import type { Transfer } from '@/types';

export const dynamic = 'force-dynamic';

function canManage(role: string): boolean {
  return role === 'admin' || role === 'operator';
}

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const type = url.searchParams.get('type') as Transfer['type'] | null;
    const status = url.searchParams.get('status') as Transfer['status'] | null;

    // Pre-existing bug fixed here: this used to always filter by
    // `scope.companyId`, which for an owner is their own unrelated billing
    // shell (see lib/auth/scope.ts) — so an owner could never see their own
    // settlement history via this route (Transfer.companyId is the
    // OPERATOR's tenant, never an owner's billing shell). An owner is now
    // scoped by `ownerId: scope.userId` instead, ignoring any client-
    // supplied `ownerId` (an owner may only ever see their own transfers).
    const companyId = scope.isAdmin ? undefined : scope.role === 'owner' ? undefined : (scope.companyId ?? '__none__');
    const ownerId = scope.role === 'owner' ? scope.userId : undefined;

    const rows = await listTransfers({
      companyId,
      ownerId,
      type: type ?? undefined,
      status: status ?? undefined,
    });

    return ok(rows);
  });
}

interface TransferBody {
  type: 'internal' | 'owner_settlement';
  amount: number;
  description?: string;
  reference?: string;
  notes?: string;
  // internal
  fromAccount?: string;
  toAccount?: string;
  // owner settlement
  ownerId?: string;
  propertyId?: string;
  settleAccountIds?: string[];
  execute?: boolean;
  // Admin-only: explicitly tag the transfer to a company (e.g. when an admin
  // triggers a settlement from inside a specific company's detail view).
  // Ignored for non-admins, who are always forced to their own scope.
  companyId?: string;
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const body = await parseBody<TransferBody>(req);
    if (!body) return fail('invalid_body');

    // Tenant key: admins may tag an explicit company (see TransferBody.companyId
    // above); everyone else is forced to their own scope — same precedent as
    // POST /api/commission-rules.
    const companyId = scope.isAdmin ? (body.companyId || null) : (scope.companyId ?? null);

    try {
      if (body.type === 'owner_settlement') {
        if (!body.ownerId) return fail('ownerId is required for an owner settlement');
        const result = await recordOwnerSettlement({
          ownerId: body.ownerId,
          amount: body.amount,
          fromAccount: body.fromAccount,
          toAccount: body.toAccount,
          description: body.description,
          companyId,
          propertyId: body.propertyId,
          reference: body.reference,
          notes: body.notes,
          createdBy: scope.userId,
          settleAccountIds: body.settleAccountIds,
          execute: body.execute,
        });
        return ok(result, { status: 201 });
      }

      // Default: internal transfer.
      if (!body.fromAccount || !body.toAccount) {
        return fail('fromAccount and toAccount are required');
      }
      const transfer = await recordInternalTransfer({
        amount: body.amount,
        fromAccount: body.fromAccount,
        toAccount: body.toAccount,
        description: body.description ?? 'internal transfer',
        companyId,
        reference: body.reference,
        notes: body.notes,
        createdBy: scope.userId,
        execute: body.execute,
      });
      return ok(transfer, { status: 201 });
    } catch (e) {
      return fail(e instanceof Error ? e.message : 'transfer_failed', 422);
    }
  });
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const body = await parseBody<{ id: string }>(req);
    if (!body?.id) return fail('id is required');

    // Tenant guard: completing a transfer moves it to `completed` (money left
    // the account, as far as the ledger is concerned). completeTransfer() looks
    // the row up by id alone, so without this any operator could settle another
    // tenant's pending payout — the same gap already fixed on GET/POST above.
    const existing = await prisma.transfer.findUnique({
      where: { id: body.id },
      select: { companyId: true },
    });
    if (!existing) return fail('not_found', 404);
    if (!scope.isAdmin && (!scope.companyId || existing.companyId !== scope.companyId)) {
      return fail('forbidden', 403);
    }

    try {
      const transfer = await completeTransfer(body.id);
      return ok(transfer);
    } catch (e) {
      return fail(e instanceof Error ? e.message : 'complete_failed', 422);
    }
  });
}
