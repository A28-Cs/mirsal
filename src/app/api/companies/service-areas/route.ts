// VIORA — Self-service company service areas (مناطق الخدمة)
//   GET /api/companies/service-areas -> the caller's own company's list of
//                                        {city, neighborhoods[]} rows.
//   PUT /api/companies/service-areas -> replace the caller's own company's
//                                        list wholesale (delete-then-create).
//
// Scoped to cleaning/maintenance supervisors managing their OWN company only
// — companyId always comes from scope.companyId, never from the request
// body, matching companies/executor/route.ts. Empty `neighborhoods` on a row
// means the whole city is covered; consumed by GET /api/companies/directory
// to let an operator filter/see which executor companies serve a given
// city/neighborhood.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

const SERVICE_AREA_ROLES = ['cleaning_supervisor', 'maintenance_supervisor'];

function normalizeAreas(input: unknown): { city: string; neighborhoods: string[] }[] | null {
  if (!Array.isArray(input)) return null;
  const byCity = new Map<string, Set<string>>();
  for (const row of input) {
    if (!row || typeof row !== 'object') return null;
    const city = (row as { city?: unknown }).city;
    const neighborhoods = (row as { neighborhoods?: unknown }).neighborhoods;
    if (typeof city !== 'string' || !city.trim()) return null;
    if (neighborhoods !== undefined && !Array.isArray(neighborhoods)) return null;
    const cityKey = city.trim();
    const set = byCity.get(cityKey) ?? new Set<string>();
    for (const n of (neighborhoods as unknown[] | undefined) ?? []) {
      if (typeof n !== 'string' || !n.trim()) return null;
      set.add(n.trim());
    }
    byCity.set(cityKey, set);
  }
  return Array.from(byCity.entries()).map(([city, set]) => ({
    city,
    neighborhoods: Array.from(set),
  }));
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!(SERVICE_AREA_ROLES.includes(scope.role) && scope.companyId)) return fail('forbidden', 403);

    const areas = await prisma.companyServiceArea.findMany({
      where: { companyId: scope.companyId },
      select: { city: true, neighborhoods: true },
      orderBy: { city: 'asc' },
    });
    return ok(areas);
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!(SERVICE_AREA_ROLES.includes(scope.role) && scope.companyId)) return fail('forbidden', 403);
    const companyId = scope.companyId;

    const body = await parseBody<{ areas?: unknown }>(req);
    const areas = normalizeAreas(body?.areas);
    if (!areas) return fail('invalid_areas');

    await prisma.$transaction([
      prisma.companyServiceArea.deleteMany({ where: { companyId } }),
      ...(areas.length
        ? [
            prisma.companyServiceArea.createMany({
              data: areas.map((a) => ({ companyId, city: a.city, neighborhoods: a.neighborhoods })),
            }),
          ]
        : []),
    ]);

    const saved = await prisma.companyServiceArea.findMany({
      where: { companyId },
      select: { city: true, neighborhoods: true },
      orderBy: { city: 'asc' },
    });
    return ok(saved);
  });
}
