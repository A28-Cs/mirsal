// VIORA — Company operational report API (admin)
//   GET /api/companies/[id]/report
//
// Produces a company-specific operational report (units + occupancy, tasks
// completed/open, maintenance status, active bookings) by filtering and
// aggregating everything on companyId — instead of the general, tenant-wide
// /reports view. All aggregation lives in the pure buildCompanyReport() helper
// so it stays unit-testable.
//
// Scoping model:
//   - units / bookings : scoped through the property's companyId (operator).
//   - tasks            : counted when the company is EITHER the owning operator
//                        (Task.companyId) OR the executing crew
//                        (Task.assigneeCompanyId), so operator, cleaning and
//                        maintenance companies all get meaningful numbers.
// Admin-only.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { buildCompanyReport } from '@/lib/reports/company-report';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const { id } = await params;
    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) return fail('company_not_found', 404);

    const [units, tasks, bookings] = await Promise.all([
      prisma.unit.findMany({
        where: { property: { companyId: id } },
        select: { id: true, status: true },
      }),
      prisma.task.findMany({
        where: {
          OR: [{ companyId: id }, { assigneeCompanyId: id }],
        },
        select: {
          id: true,
          type: true,
          status: true,
          companyId: true,
          assigneeCompanyId: true,
        },
      }),
      prisma.booking.findMany({
        where: { property: { companyId: id } },
        select: { id: true, status: true },
      }),
    ]);

    const report = buildCompanyReport({
      units,
      // Prisma enums line up 1:1 with the domain types used by the builder.
      tasks: tasks.map((t) => ({
        id: t.id,
        type: t.type,
        status: t.status,
        companyId: t.companyId ?? undefined,
        assigneeCompanyId: t.assigneeCompanyId ?? undefined,
      })),
      bookings,
    });

    return ok({
      companyId: id,
      companyName: company.name,
      companyType: company.type,
      generatedAt: new Date().toISOString(),
      report,
    });
  });
}
