// VIORA — minimal active-operator-company picker
//   GET /api/companies/operators
//
// Used by an owner adding their own property to pick which operating company
// will manage it. Deliberately NOT a reuse of GET /api/companies (which
// returns every status — pending/suspended/rejected — plus sensitive fields
// like contactEmail/crNumber/vatNumber/adminNote): this route returns only
// the minimum an owner needs to pick from a list.

import { prisma } from '@/lib/prisma';
import { ok, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const rows = await prisma.company.findMany({
      where: { type: 'operator', status: 'active' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return ok(rows);
  });
}
