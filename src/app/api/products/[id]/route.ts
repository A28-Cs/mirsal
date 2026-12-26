// VIORA — Single store product API
//   PATCH  /api/products/:id  -> update a listing
//   DELETE /api/products/:id  -> remove a listing
//
// 2026-08-24: the supplier role was removed platform-wide — the catalogue is
// now ADMIN-MANAGED, so both handlers are admin-only.

import { prisma } from '@/lib/prisma';
import { mapProduct } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { Product } from '@/types';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);

    const body = await parseBody<Partial<Product>>(req);
    if (!body) return fail('invalid_body');

    if (body.price !== undefined) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) return fail('invalid_price');
    }

    const updated = await prisma.product.update({
      where: { id },
      data: {
        ...(body.nameAr !== undefined && { nameAr: body.nameAr.trim() }),
        ...(body.category !== undefined && { category: body.category.trim() }),
        ...(body.price !== undefined && { price: Math.round(Number(body.price)) }),
        ...(body.unit !== undefined && { unit: body.unit.trim() }),
        ...(body.description !== undefined && { description: body.description.trim() }),
        ...(body.emoji !== undefined && { emoji: body.emoji?.trim() || null }),
        ...(body.image !== undefined && { image: body.image?.trim() || null }),
      },
    });
    return ok(mapProduct(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) return fail('not_found', 404);

    await prisma.product.delete({ where: { id } });
    return ok({ id });
  });
}
