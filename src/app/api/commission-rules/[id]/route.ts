// VIORA — Commission rule item API
//   PATCH  /api/commission-rules/[id]  -> update (admin/operator only)
//   DELETE /api/commission-rules/[id]  -> delete (admin/operator only)

import { prisma } from '@/lib/prisma';
import { mapCommissionRule } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { CommissionRule } from '@/types';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

function canManage(role: string): boolean {
  return role === 'admin' || role === 'operator';
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.commissionRule.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);
    // Tenants may only edit their own company's rules.
    if (!scope.isAdmin && existing.companyId !== (scope.companyId ?? null)) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<Partial<CommissionRule>>(req);
    if (!body) return fail('invalid_body');

    const data: Prisma.CommissionRuleUpdateInput = {};
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.basis !== undefined) data.basis = body.basis === 'flat' ? 'flat' : 'percentage';
    if (body.rate !== undefined) data.rate = Math.min(100, Math.max(0, Number(body.rate)));
    if (body.flatAmount !== undefined) data.flatAmount = Math.max(0, Math.round(Number(body.flatAmount)));
    if (body.ownerId !== undefined) data.ownerId = body.ownerId || null;
    if (body.propertyId !== undefined) data.propertyId = body.propertyId || null;
    if (body.source !== undefined) data.source = body.source ?? null;
    if (body.priority !== undefined) data.priority = Math.round(Number(body.priority)) || 0;
    if (body.isActive !== undefined) data.isActive = body.isActive;

    const updated = await prisma.commissionRule.update({ where: { id }, data });
    return ok(mapCommissionRule(updated));
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!canManage(scope.role)) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.commissionRule.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);
    if (!scope.isAdmin && existing.companyId !== (scope.companyId ?? null)) {
      return fail('forbidden', 403);
    }

    await prisma.commissionRule.delete({ where: { id } });
    return ok({ id });
  });
}
