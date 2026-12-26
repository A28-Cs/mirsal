// VIORA — Single task API
//   PATCH  /api/tasks/:id   -> update fields; if an `audit` entry is supplied it
//                              is appended atomically (mirrors updateTaskWithAudit)
//   DELETE /api/tasks/:id   -> delete (audit rows cascade)

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapTask, mapBooking } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { runAutomation } from '@/lib/automation/engine';
import { validateTaskCloseGuard } from '@/lib/automation/cleaning';
import {
  createNotification,
  safeNotify,
  taskAssignedNotification,
} from '@/lib/notifications/create';
import { notifyWorkerTaskAssignedWhatsApp } from '@/lib/messages/task-assigned-whatsapp';
import { getRequestScope, taskWhere, mergeWhere } from '@/lib/auth/scope';
import { workerRoleForTaskType, isAssignFirstHopRole } from '@/lib/task-permissions';
import { getApprovedExecutorCompanyIds, isExecutorTaskType } from '@/lib/partnerships';
import type { Task, TaskAuditEntry } from '@/types';

export const dynamic = 'force-dynamic';

type PatchBody = Partial<Task> & { audit?: TaskAuditEntry };

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const body = await parseBody<PatchBody>(req);
    if (!body) return fail('invalid_body');

    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    // Tenant isolation: a task is only reachable if it falls within the
    // caller's own visibility scope (own company, assigned to them, or
    // routed to their executor company) — same rule as the task list.
    const prev = await prisma.task.findFirst({
      where: mergeWhere({ id }, taskWhere(scope)),
      select: {
        status: true,
        type: true,
        photoBefore: true,
        photoAfter: true,
        assignedTo: true,
        companyId: true,
      },
    });
    if (!prev) return fail('not_found', 404);

    // ---- Distribution guard: a cleaning/maintenance SUPERVISOR reassigning
    // `assignedTo` may only hand the task to a worker from their OWN crew
    // (User.supervisorId === them) — the actual enforcement behind "a
    // supervisor can't assign to another supervisor's worker" (mirrors
    // canDistribute in lib/task-permissions.ts, which only checks the task's
    // own state; the crew membership check has to happen here against the
    // DB). This covers the second hop only (task already `assigned`, being
    // redistributed). The first hop (new → assigned) is guarded just below,
    // but only for MAINTENANCE — a cleaning task's first hop stays open to
    // any manager, unchanged (see canPerformTransition's 'assign' case).
    if (scope.isSupervisor && body.assignedTo !== undefined && body.assignedTo !== prev.assignedTo) {
      if (body.assignedTo) {
        const effectiveType = body.type ?? prev.type;
        const requiredWorkerRole = workerRoleForTaskType(effectiveType);
        const target = await prisma.user.findUnique({
          where: { id: body.assignedTo },
          select: { role: true, isActive: true, supervisorId: true },
        });
        if (
          !target ||
          !target.isActive ||
          target.role !== requiredWorkerRole ||
          target.supervisorId !== scope.userId
        ) {
          return fail('worker_not_in_your_crew', 403);
        }
      }
    }

    // ---- First-hop guard: on a MAINTENANCE report still in `new` status,
    // only admin/operator may set `assignedTo` (the initial hand-off to a
    // supervisor) — a supervisor, worker, or direct API call may never do
    // this, even though the block above only restricts `scope.isSupervisor`.
    // The second hop (supervisor → worker, task already `assigned`) is the
    // block above and is untouched by this one.
    if (
      (body.type ?? prev.type) === 'maintenance' &&
      prev.status === 'new' &&
      body.assignedTo !== undefined &&
      body.assignedTo !== prev.assignedTo
    ) {
      if (!isAssignFirstHopRole(scope.role)) {
        return fail('forbidden', 403);
      }
      if (body.assignedTo) {
        const target = await prisma.user.findUnique({
          where: { id: body.assignedTo },
          select: { role: true, isActive: true },
        });
        if (!target || !target.isActive || target.role !== 'maintenance_supervisor') {
          return fail('invalid_assignee', 403);
        }
      }
    }

    // ---- Partnership gate. Two independent triggers, same underlying rule as
    // POST /api/tasks (see lib/partnerships.ts): the operating company must
    // hold >=1 APPROVED CompanyPartnership of the resulting type.
    //   (a) TYPE CHANGE onto cleaning/maintenance: without this, a 'general'
    //       task (never gated at creation) could be silently retyped around
    //       the block.
    //   (b) REASSIGNMENT (the task already is/becomes cleaning/maintenance):
    //       the resolved assignee's company must itself be an approved
    //       partner — this is what AssignTaskModal's later reassignment flow
    //       depends on, not just initial creation.
    // Also resolves the new assignee's companyId (any task type, not just
    // gated ones) so it can be persisted onto `assigneeCompanyId` below —
    // same latent-gap fix POST /api/tasks makes (see its own comment).
    const reassigning = body.assignedTo !== undefined && body.assignedTo !== prev.assignedTo && !!body.assignedTo;
    let resolvedAssigneeCompanyId: string | null | undefined;
    if (reassigning) {
      const assignee = await prisma.user.findUnique({
        where: { id: body.assignedTo! },
        select: { companyId: true },
      });
      resolvedAssigneeCompanyId = assignee?.companyId ?? null;
    }
    {
      const effectiveType = body.type ?? prev.type;
      const typeChangedOntoGated =
        body.type !== undefined && body.type !== prev.type && isExecutorTaskType(effectiveType);

      if (!scope.isAdmin && isExecutorTaskType(effectiveType) && (typeChangedOntoGated || reassigning)) {
        const operatorCompanyId = prev.companyId;
        if (!operatorCompanyId) return fail('no_operating_company', 400);
        const approved = await getApprovedExecutorCompanyIds(operatorCompanyId, effectiveType);
        if (approved.length === 0) return fail('no_approved_partnership', 403);

        if (reassigning && (!resolvedAssigneeCompanyId || !approved.includes(resolvedAssigneeCompanyId))) {
          return fail('assignee_not_partner', 403);
        }
      }
    }

    // ---- Close-guard: a cleaning/maintenance task can NOT be closed
    // (completed/approved) unless BOTH the "before" and "after" photos exist.
    // We validate against the resulting photo arrays (incoming values override
    // the stored ones) so the invariant holds even if the UI is bypassed.
    if (body.status === 'completed' || body.status === 'approved') {
      const nextBefore = body.photoBefore ?? prev.photoBefore;
      const nextAfter = body.photoAfter ?? prev.photoAfter;
      const guardError = validateTaskCloseGuard({
        type: prev.type,
        nextStatus: body.status,
        photoBefore: nextBefore,
        photoAfter: nextAfter,
      });
      if (guardError) return fail(guardError, 422);
    }

    const updated = await prisma.task.update({
      where: { id },
      data: {
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.assignedTo !== undefined ? { assignedTo: body.assignedTo } : {}),
        ...(reassigning ? { assigneeCompanyId: resolvedAssigneeCompanyId } : {}),
        ...(body.assignedCompany !== undefined ? { assignedCompany: body.assignedCompany } : {}),
        ...(body.photoReport !== undefined ? { photoReport: body.photoReport } : {}),
        ...(body.photoBefore !== undefined ? { photoBefore: body.photoBefore } : {}),
        ...(body.photoAfter !== undefined ? { photoAfter: body.photoAfter } : {}),
        ...(body.checklist !== undefined ? { checklist: body.checklist as object[] } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.scheduledDate !== undefined ? { scheduledDate: new Date(body.scheduledDate) } : {}),
        ...(body.startTime !== undefined ? { startTime: body.startTime ? new Date(body.startTime) : null } : {}),
        ...(body.endTime !== undefined ? { endTime: body.endTime ? new Date(body.endTime) : null } : {}),
        ...(body.recurrence !== undefined
          ? {
              recurrence:
                body.recurrence && body.recurrence.frequency && body.recurrence.frequency !== 'none'
                  ? (body.recurrence as unknown as object)
                  : Prisma.DbNull,
            }
          : {}),
        ...(body.completedAt !== undefined ? { completedAt: body.completedAt ? new Date(body.completedAt) : null } : {}),
        ...(body.approvedBy !== undefined ? { approvedBy: body.approvedBy } : {}),
        ...(body.approvedAt !== undefined ? { approvedAt: body.approvedAt ? new Date(body.approvedAt) : null } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.faultType !== undefined ? { faultType: body.faultType } : {}),
        ...(body.technicianNotes !== undefined ? { technicianNotes: body.technicianNotes } : {}),
        ...(body.spareParts !== undefined ? { spareParts: body.spareParts } : {}),
        ...(body.cost !== undefined ? { cost: body.cost } : {}),
        // Append a lifecycle audit entry in the same write when provided.
        ...(body.audit
          ? {
              auditLog: {
                create: {
                  action: body.audit.action,
                  fromStatus: body.audit.fromStatus ?? null,
                  toStatus: body.audit.toStatus,
                  actorId: body.audit.actorId,
                  actorName: body.audit.actorName,
                  actorRole: body.audit.actorRole,
                  note: body.audit.note ?? null,
                },
              },
            }
          : {}),
      },
      include: { auditLog: { orderBy: { at: 'asc' } } },
    });

    // ---- Notify the new assignee whenever the task changes hands (an operator
    // assigning a supervisor, or a supervisor distributing to a worker).
    if (updated.assignedTo && updated.assignedTo !== prev.assignedTo) {
      await safeNotify(() =>
        createNotification(
          taskAssignedNotification({
            title: updated.title,
            assigneeId: updated.assignedTo!,
            taskType: updated.type as Task['type'],
          }),
        ),
      );
      await notifyWorkerTaskAssignedWhatsApp({
        assigneeId: updated.assignedTo,
        title: updated.title,
        unitId: updated.unitId,
      });
    }

    // ---- Automation: fire 'task_completed' when a task transitions to
    // completed and is linked to a booking. Non-blocking.
    if (
      body.status === 'completed' &&
      prev?.status !== 'completed' &&
      updated.bookingId
    ) {
      const booking = await prisma.booking
        .findUnique({ where: { id: updated.bookingId } })
        .catch(() => null);
      if (booking) {
        await runAutomation('task_completed', mapBooking(booking)).catch(() => 0);
      }
    }

    return ok(mapTask(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const existing = await prisma.task.findFirst({
      where: mergeWhere({ id }, taskWhere(scope)),
      select: { id: true },
    });
    if (!existing) return fail('not_found', 404);

    await prisma.task.delete({ where: { id } });
    return ok({ id });
  });
}
