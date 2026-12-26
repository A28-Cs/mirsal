// VIORA — Company partnership requests collection API
//   GET  /api/company-partnerships?box=incoming|outgoing&status=  -> inbox/outbox
//   POST /api/company-partnerships                                 -> operator requests a partnership
//
// The operator<->executor-company handshake required before a cleaning/
// maintenance Task can be created for that executor (see CompanyPartnership
// in the schema and the gate in POST /api/tasks + PATCH /api/tasks/[id]).
// Company-to-company handshake, adapted for
// a company-to-company (not company-to-individual-owner) relationship and
// the 2-per-type cap.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapCompanyPartnership } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { isExecutorTaskType, PARTNERSHIP_CAP } from '@/lib/partnerships';
import {
  safeNotify,
  createNotification,
  companyPartnershipRequestedNotification,
} from '@/lib/notifications/create';
import type { CompanyPartnershipStatus } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Executor sessions only ever read PERSONAL notifications (see the doc
 * comment on companyPartnershipRequestedNotification) — notify every active
 * supervisor of the executor company individually, one row + push each.
 */
async function notifyExecutorSupervisors(executorCompanyId: string, operatorCompanyName: string) {
  const supervisors = await prisma.user.findMany({
    where: {
      companyId: executorCompanyId,
      role: { in: ['cleaning_supervisor', 'maintenance_supervisor'] },
      isActive: true,
    },
    select: { id: true },
  });
  await Promise.all(
    supervisors.map((s) =>
      safeNotify(() =>
        createNotification(
          companyPartnershipRequestedNotification({
            operatorCompanyName,
            audience: 'user',
            userId: s.id,
          }),
        ),
      ),
    ),
  );
}

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const box = url.searchParams.get('box') === 'outgoing' ? 'outgoing' : 'incoming';
    const status = url.searchParams.get('status') as CompanyPartnershipStatus | null;

    let where: Record<string, unknown>;
    if (scope.isAdmin) {
      where = {};
    } else if (box === 'outgoing') {
      // What THIS user sent, regardless of role elsewhere.
      where = { requestedById: scope.userId };
    } else if (scope.isSupervisor && scope.companyId) {
      where = { executorCompanyId: scope.companyId };
    } else if (scope.role === 'operator' && scope.companyId) {
      where = { operatorCompanyId: scope.companyId };
    } else {
      return ok([]);
    }
    if (status) where = { ...where, status };

    const rows = await prisma.companyPartnership.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        requestedBy: { select: { name: true } },
        respondedBy: { select: { name: true } },
      },
    });

    // operatorCompanyId/executorCompanyId are plain columns (see schema
    // comment) — batch-resolve display names, no join.
    const operatorIds = Array.from(new Set(rows.map((r) => r.operatorCompanyId)));
    const executorIds = Array.from(new Set(rows.map((r) => r.executorCompanyId)));
    const companyIds = Array.from(new Set([...operatorIds, ...executorIds]));
    const companies = companyIds.length
      ? await prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } })
      : [];
    const nameById = new Map(companies.map((c) => [c.id, c.name]));

    return ok(
      rows.map((r) =>
        mapCompanyPartnership(r, {
          operatorCompanyName: nameById.get(r.operatorCompanyId),
          executorCompanyName: nameById.get(r.executorCompanyId),
        }),
      ),
    );
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!(scope.role === 'operator' && scope.companyId)) return fail('forbidden', 403);

    const body = await parseBody<{ executorCompanyId?: string }>(req);
    if (!body?.executorCompanyId) return fail('missing_fields');

    const executorCompany = await prisma.company.findFirst({
      where: { id: body.executorCompanyId, type: { in: ['cleaning', 'maintenance'] }, status: 'active' },
    });
    if (!executorCompany) return fail('invalid_executor_company', 400);
    const executorType = executorCompany.type;
    if (!isExecutorTaskType(executorType)) return fail('invalid_executor_company', 400);

    const existingPending = await prisma.companyPartnership.findFirst({
      where: { operatorCompanyId: scope.companyId, executorCompanyId: executorCompany.id, status: 'pending' },
    });
    if (existingPending) return fail('request_already_pending', 409);

    const operatorCompanyId = scope.companyId;
    const requestedById = scope.userId;

    // Race-safe cap check: two concurrent requests for the same operator+type
    // must not both read count=1 and both insert, landing above the cap.
    // Postgres default ReadCommitted wouldn't catch that — force Serializable
    // and retry once on a 40001 conflict (this codebase's only numeric cap so
    // far — no prior precedent to reuse).
    let created;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        created = await prisma.$transaction(
          async (tx) => {
            const activeCount = await tx.companyPartnership.count({
              where: { operatorCompanyId, executorType, status: { in: ['pending', 'approved'] } },
            });
            if (activeCount >= PARTNERSHIP_CAP) {
              throw new Error('partnership_cap_reached');
            }
            return tx.companyPartnership.create({
              data: {
                operatorCompanyId,
                executorCompanyId: executorCompany.id,
                executorType,
                requestedById,
              },
              include: { requestedBy: { select: { name: true } } },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        break;
      } catch (err) {
        if (err instanceof Error && err.message === 'partnership_cap_reached') {
          return fail('partnership_cap_reached', 409);
        }
        const code = (err as { code?: string })?.code;
        if (code === 'P2034' || code === '40001') {
          if (attempt === 0) continue; // one retry on a serialization conflict
        }
        throw err;
      }
    }
    if (!created) return fail('internal_error', 500);

    const operator = await prisma.company.findUnique({ where: { id: operatorCompanyId }, select: { name: true } });
    await notifyExecutorSupervisors(executorCompany.id, operator?.name ?? '—');

    return ok(mapCompanyPartnership(created, { executorCompanyName: executorCompany.name }), { status: 201 });
  });
}
