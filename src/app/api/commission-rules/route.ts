// VIORA — Commission rules API (automated commission engine config)
//   GET    /api/commission-rules   -> list rules (company-scoped)
//   POST   /api/commission-rules   -> create a rule (admin/operator only)
//
// Rules drive the automated commission engine (src/lib/finance/owner-payout.ts)
// so operators no longer enter commission manually as a transaction.

import { prisma } from '@/lib/prisma';
import { mapCommissionRule } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { CommissionRule } from '@/types';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/** Only platform admins and operators may manage commission rules. */
function canManage(role: string): boolean {
  return role === 'admin' || role === 'operator';
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    // Admins see everything; operators see their own company's rules
    // (companyId === null rows are legacy/global and visible to admins only).
    // An OWNER's companyId is their billing shell (never a rule's tenant key),
    // which used to make this silently return zero rows for them — they now
    // get exactly the rules that target THEM: their ownerId or one of their
    // own properties. Company-default rules (no owner/property narrowing)
    // stay operator-internal.
    let where: Prisma.CommissionRuleWhereInput;
    if (scope.isAdmin) {
      where = {};
    } else if (scope.role === 'owner') {
      const ownProperties = await prisma.property.findMany({
        where: { ownerId: scope.userId },
        select: { id: true },
      });
      where = {
        OR: [
          { ownerId: scope.userId },
          { propertyId: { in: ownProperties.map((p) => p.id) } },
        ],
      };
    } else {
      where = { companyId: scope.companyId ?? '__none__' };
    }
    const rows = await prisma.commissionRule.findMany({
      where,
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    });
    return ok(rows.map(mapCommissionRule));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const body = await parseBody<Partial<CommissionRule>>(req);
    const name = body?.name?.trim();
    if (!name) return fail('missing_fields');

    const basis = body?.basis === 'flat' ? 'flat' : 'percentage';
    const rate = basis === 'percentage' ? Math.min(100, Math.max(0, Number(body?.rate ?? 0))) : 0;
    const flatAmount = basis === 'flat' ? Math.max(0, Math.round(Number(body?.flatAmount ?? 0))) : 0;

    const created = await prisma.commissionRule.create({
      data: {
        name,
        basis,
        rate,
        flatAmount,
        ownerId: body?.ownerId || null,
        propertyId: body?.propertyId || null,
        source: body?.source ?? null,
        priority: Math.round(Number(body?.priority ?? 0)) || 0,
        isActive: body?.isActive ?? true,
        // Tenant key: admins may create global rules; others are scoped to their company.
        companyId: scope.isAdmin ? (body?.companyId || null) : (scope.companyId ?? null),
      },
    });
    return ok(mapCommissionRule(created), { status: 201 });
  });
}
