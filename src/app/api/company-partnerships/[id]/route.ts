// VIORA — respond to / manage a single company partnership request
//   PATCH /api/company-partnerships/:id
//     { action: 'approve' | 'reject' | 'withdraw' | 'end', note? }
//
// approve:  only the executor company's supervisor(s) (or admin), only while
//           pending. Re-checks the 2-per-type cap inside the transaction —
//           a request can sit pending a while, and the operator may have had
//           a different one of the same type approved in the meantime. If
//           approving this one would push the operator's approved count for
//           this executorType above PARTNERSHIP_CAP, it is auto-rejected
//           instead (surfaces the race outcome rather than silently
//           exceeding the cap) and the operator is notified.
// reject:   only the executor's supervisor(s) (or admin), only while pending.
// withdraw: only the requester (or admin), only while pending.
// end:      either party to an APPROVED partnership. No cascade to existing
//           Task rows — historical tasks keep whatever assigneeCompanyId
//           they already had; only FUTURE task creation re-checks the gate.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapCompanyPartnership } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { PARTNERSHIP_CAP } from '@/lib/partnerships';
import {
  safeNotify,
  createNotification,
  companyPartnershipApprovedNotification,
  companyPartnershipRejectedNotification,
  companyPartnershipEndedNotification,
} from '@/lib/notifications/create';

export const dynamic = 'force-dynamic';

type Action = 'approve' | 'reject' | 'withdraw' | 'end';
const ACTIONS: Action[] = ['approve', 'reject', 'withdraw', 'end'];

/** See the matching helper in ../route.ts — executor sessions are personal-only. */
async function notifyExecutorSupervisors(
  executorCompanyId: string,
  buildNotification: (userId: string) => Parameters<typeof createNotification>[0],
) {
  const supervisors = await prisma.user.findMany({
    where: {
      companyId: executorCompanyId,
      role: { in: ['cleaning_supervisor', 'maintenance_supervisor'] },
      isActive: true,
    },
    select: { id: true },
  });
  await Promise.all(
    supervisors.map((s) => safeNotify(() => createNotification(buildNotification(s.id)))),
  );
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const request = await prisma.companyPartnership.findUnique({ where: { id } });
    if (!request) return fail('not_found', 404);

    const body = await parseBody<{ action?: Action; note?: string }>(req);
    const action = body?.action;
    if (!action || !ACTIONS.includes(action)) return fail('invalid_action');

    const isRecipient = scope.isAdmin || (scope.isSupervisor && scope.companyId === request.executorCompanyId);
    const isRequester = scope.isAdmin || request.requestedById === scope.userId;
    const isOperatorParty = scope.isAdmin || (scope.role === 'operator' && scope.companyId === request.operatorCompanyId);
    const isParty = isRecipient || isOperatorParty;

    if ((action === 'approve' || action === 'reject') && !isRecipient) return fail('forbidden', 403);
    if (action === 'withdraw' && !isRequester) return fail('forbidden', 403);
    if (action === 'end' && !isParty) return fail('forbidden', 403);
    if ((action === 'approve' || action === 'reject' || action === 'withdraw') && request.status !== 'pending') {
      return fail('already_reviewed', 409);
    }
    if (action === 'end' && request.status !== 'approved') return fail('not_active', 409);

    const [operator, executor] = await Promise.all([
      prisma.company.findUnique({ where: { id: request.operatorCompanyId }, select: { name: true } }),
      prisma.company.findUnique({ where: { id: request.executorCompanyId }, select: { name: true } }),
    ]);
    const operatorName = operator?.name ?? '—';
    const executorName = executor?.name ?? '—';

    if (action === 'approve') {
      let updated;
      try {
        updated = await prisma.$transaction(
          async (tx) => {
            const activeApproved = await tx.companyPartnership.count({
              where: {
                operatorCompanyId: request.operatorCompanyId,
                executorType: request.executorType,
                status: 'approved',
              },
            });
            if (activeApproved >= PARTNERSHIP_CAP) {
              // Cap filled by another request approved in the meantime —
              // auto-reject this one instead of silently exceeding the cap.
              return tx.companyPartnership.update({
                where: { id },
                data: {
                  status: 'rejected',
                  respondedById: scope.userId,
                  respondedAt: new Date(),
                  note: 'partnership_cap_reached (auto-rejected on approve)',
                },
              });
            }
            return tx.companyPartnership.update({
              where: { id },
              data: { status: 'approved', respondedById: scope.userId, respondedAt: new Date(), note: body?.note ?? null },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'P2034') {
          return fail('conflict_retry', 409);
        }
        throw err;
      }

      if (updated.status === 'rejected') {
        await safeNotify(() =>
          createNotification(
            companyPartnershipRejectedNotification({
              executorCompanyName: executorName,
              audience: 'company',
              companyId: request.operatorCompanyId,
            }),
          ),
        );
        return ok(mapCompanyPartnership(updated, { operatorCompanyName: operatorName, executorCompanyName: executorName }));
      }

      await safeNotify(() =>
        createNotification(
          companyPartnershipApprovedNotification({
            executorCompanyName: executorName,
            audience: 'company',
            companyId: request.operatorCompanyId,
          }),
        ),
      );
      return ok(mapCompanyPartnership(updated, { operatorCompanyName: operatorName, executorCompanyName: executorName }));
    }

    if (action === 'reject' || action === 'withdraw') {
      const newStatus = action === 'reject' ? 'rejected' : 'withdrawn';
      const updated = await prisma.companyPartnership.update({
        where: { id },
        data: { status: newStatus, respondedById: scope.userId, respondedAt: new Date(), note: body?.note ?? null },
      });

      if (action === 'reject') {
        await safeNotify(() =>
          createNotification(
            companyPartnershipRejectedNotification({
              executorCompanyName: executorName,
              audience: 'company',
              companyId: request.operatorCompanyId,
            }),
          ),
        );
      }

      return ok(mapCompanyPartnership(updated, { operatorCompanyName: operatorName, executorCompanyName: executorName }));
    }

    // action === 'end'
    const updated = await prisma.companyPartnership.update({
      where: { id },
      data: { status: 'ended', respondedById: scope.userId, respondedAt: new Date(), note: body?.note ?? null },
    });

    if (scope.isSupervisor || scope.isAdmin) {
      // Executor ended it (or admin) — notify the operator company.
      await safeNotify(() =>
        createNotification(
          companyPartnershipEndedNotification({
            counterpartName: executorName,
            audience: 'company',
            companyId: request.operatorCompanyId,
          }),
        ),
      );
    }
    if (scope.role === 'operator' || scope.isAdmin) {
      // Operator ended it (or admin) — notify the executor's supervisor(s)
      // personally (executor sessions only read personal notifications).
      await notifyExecutorSupervisors(request.executorCompanyId, (userId) =>
        companyPartnershipEndedNotification({ counterpartName: operatorName, audience: 'user', userId }),
      );
    }

    return ok(mapCompanyPartnership(updated, { operatorCompanyName: operatorName, executorCompanyName: executorName }));
  });
}
