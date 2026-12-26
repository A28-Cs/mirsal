// VIORA — Store / marketplace products API
//   GET  /api/products                -> list catalogue items
//   GET  /api/products?category=...   -> filter by category key
//   POST /api/products                -> list a new item
//
// The store is a shared catalogue: every authenticated role in
// api-permissions 'products'.read may browse it (operators and cleaning
// crews order from it). 2026-08-24: the supplier role was removed
// platform-wide — the catalogue is now ADMIN-MANAGED; only an admin may
// list a new item.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapProduct } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { Product } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const category = new URL(req.url).searchParams.get('category');
    const where: Prisma.ProductWhereInput = category ? { category } : {};

    const rows = await prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapProduct));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<Partial<Product>>(req);
    const nameAr = body?.nameAr?.trim();
    if (!nameAr) return fail('missing_fields');

    const price = Number(body?.price ?? 0);
    if (!Number.isFinite(price) || price < 0) return fail('invalid_price');

    const created = await prisma.product.create({
      data: {
        nameAr,
        category: body?.category?.trim() || 'amenities',
        price: Math.round(price),
        unit: body?.unit?.trim() || 'قطعة',
        description: body?.description?.trim() || '',
        emoji: body?.emoji?.trim() || null,
        image: body?.image?.trim() || null,
      },
    });
    return ok(mapProduct(created), { status: 201 });
  });
}
