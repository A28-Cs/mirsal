// VIORA — Store order requests collection API
//   GET  /api/orders          -> the caller's own company's orders (admin sees all)
//   POST /api/orders          -> place a new order request (no payment)
//
// Mirrors the CompanyPartnership request/respond shape: a buyer places a
// pending request, an admin later confirms/rejects/fulfills it (see
// PATCH /api/orders/[id]), and the requester is notified on any change.
// Prices are never trusted from the client — every item is re-priced from
// the current Product row and snapshotted onto the OrderItem.

import { prisma } from '@/lib/prisma';
import { mapOrder } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, orderWhere } from '@/lib/auth/scope';
import {
  safeNotify,
  createNotification,
  orderRequestedNotification,
} from '@/lib/notifications/create';
import type { OrderStatus } from '@/types';

export const dynamic = 'force-dynamic';

const BUYER_ROLES = ['operator', 'cleaning_supervisor', 'cleaning_worker'];

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const status = url.searchParams.get('status') as OrderStatus | null;

    let where = orderWhere(scope);
    if (status) where = { ...(where as Record<string, unknown>), status };

    const rows = await prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        items: true,
        requestedBy: { select: { name: true } },
        respondedBy: { select: { name: true } },
      },
    });

    // companyId is a plain column (no Prisma relation, matching
    // CompanyPartnership) — batch-resolve display names for the admin list.
    const companyIds = Array.from(new Set(rows.map((r) => r.companyId)));
    const companies = companyIds.length
      ? await prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } })
      : [];
    const nameById = new Map(companies.map((c) => [c.id, c.name]));

    return ok(rows.map((r) => mapOrder(r, { companyName: nameById.get(r.companyId) })));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!(BUYER_ROLES.includes(scope.role) && scope.companyId)) return fail('forbidden', 403);

    const body = await parseBody<{
      items?: { productId?: string; quantity?: number }[];
      note?: string;
    }>(req);
    const rawItems = body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) return fail('missing_fields');

    const cleanItems = rawItems
      .filter((i): i is { productId: string; quantity?: number } => Boolean(i?.productId))
      .map((i) => ({ productId: i.productId, quantity: Math.max(1, Math.floor(i.quantity ?? 1)) }));
    if (cleanItems.length === 0) return fail('missing_fields');

    const productIds = Array.from(new Set(cleanItems.map((i) => i.productId)));
    const products = await prisma.product.findMany({ where: { id: { in: productIds } } });
    const productById = new Map(products.map((p) => [p.id, p]));

    const itemsData = cleanItems
      .filter((i) => productById.has(i.productId))
      .map((i) => {
        const p = productById.get(i.productId)!;
        return { productId: p.id, nameAr: p.nameAr, price: p.price, unit: p.unit, quantity: i.quantity };
      });
    if (itemsData.length === 0) return fail('invalid_products', 400);

    const totalAmount = itemsData.reduce((sum, i) => sum + i.price * i.quantity, 0);

    const created = await prisma.order.create({
      data: {
        companyId: scope.companyId,
        requestedById: scope.userId,
        note: body?.note?.trim() || null,
        totalAmount,
        items: { create: itemsData },
      },
      include: { items: true, requestedBy: { select: { name: true } } },
    });

    await safeNotify(() =>
      createNotification(
        orderRequestedNotification({
          requesterName: created.requestedBy?.name ?? '—',
          itemCount: itemsData.length,
          audience: 'platform',
        }),
      ),
    );

    return ok(mapOrder(created), { status: 201 });
  });
}
