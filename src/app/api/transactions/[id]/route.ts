// VIORA — Single transaction API
//   DELETE /api/transactions/:id   -> delete

import { prisma } from '@/lib/prisma';
import { ok, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    await prisma.transaction.delete({ where: { id } });
    return ok({ id });
  });
}
