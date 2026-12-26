// VIORA — Operator-facing partner-company directory
//   GET /api/companies/directory?type=cleaning|maintenance
//
// Lets an operator browse active cleaning/maintenance companies to send a
// CompanyPartnership request to (see /api/company-partnerships). Deliberately
// separate from GET /api/companies (admin/owner-only onboarding panel, see
// api-permissions.ts) — this route exposes only the minimal contact fields a
// prospective partner needs to see, plus the caller's own partnership status
// against each one, never the internal admin fields `mapCompany` returns.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { isExecutorTaskType } from '@/lib/partnerships';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && !(scope.role === 'operator' && scope.companyId)) {
      return fail('forbidden', 403);
    }

    const url = new URL(req.url);
    const type = url.searchParams.get('type');
    if (!type || !isExecutorTaskType(type)) return fail('invalid_type');
    const city = url.searchParams.get('city')?.trim() || null;
    const neighborhood = url.searchParams.get('neighborhood')?.trim() || null;

    const where: Prisma.CompanyWhereInput = { type, status: 'active' };
    if (city) {
      where.serviceAreas = {
        some: {
          city: { equals: city, mode: 'insensitive' },
          ...(neighborhood
            ? { OR: [{ neighborhoods: { isEmpty: true } }, { neighborhoods: { has: neighborhood } }] }
            : {}),
        },
      };
    }

    const companies = await prisma.company.findMany({
      where,
      select: {
        id: true,
        name: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true,
        serviceAreas: { select: { city: true, neighborhoods: true }, orderBy: { city: 'asc' } },
      },
      orderBy: { name: 'asc' },
    });

    let statusByCompanyId = new Map<string, string>();
    if (scope.companyId && companies.length) {
      const rows = await prisma.companyPartnership.findMany({
        where: {
          operatorCompanyId: scope.companyId,
          executorCompanyId: { in: companies.map((c) => c.id) },
          status: { in: ['pending', 'approved'] },
        },
        select: { executorCompanyId: true, status: true },
      });
      statusByCompanyId = new Map(rows.map((r) => [r.executorCompanyId, r.status]));
    }

    return ok(
      companies.map((c) => ({
        id: c.id,
        name: c.name,
        contactName: c.contactName,
        contactPhone: c.contactPhone,
        contactEmail: c.contactEmail,
        serviceAreas: c.serviceAreas,
        // 'none' | 'pending' | 'approved' — drives the directory row's button.
        partnershipStatus: statusByCompanyId.get(c.id) ?? 'none',
      })),
    );
  });
}
