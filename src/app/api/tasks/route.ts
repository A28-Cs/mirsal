// VIORA — tasks collection route.
// VIORA — Tasks collection API
//   GET  /api/tasks              -> list all tasks (with audit log)
//   GET  /api/tasks?type=...     -> filter by cleaning|maintenance
//   POST /api/tasks              -> create a task (+ initial 'created' audit entry)

import { prisma } from '@/lib/prisma';
import { mapTask } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, taskWhere, mergeWhere } from '@/lib/auth/scope';
import { isAssignFirstHopRole } from '@/lib/task-permissions';
import { getApprovedExecutorCompanyIds, isExecutorTaskType } from '@/lib/partnerships';
import {
  createNotification,
  safeNotify,
  propertyScope,
  taskCreatedNotification,
  taskAssignedNotification,
  maintenanceUrgentNotification,
} from '@/lib/notifications/create';
import { notifyWorkerTaskAssignedWhatsApp } from '@/lib/messages/task-assigned-whatsapp';
import type { Task, TaskType } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const url = new URL(req.url);
    const type = url.searchParams.get('type') as TaskType | null;
    // Operator/owner sees tasks of its properties; cleaning/maintenance company
    // sees only tasks routed to it; admin sees all.
    const where = mergeWhere(type ? { type } : undefined, taskWhere(scope));
    const rows = await prisma.task.findMany({
      where,
      include: { auditLog: { orderBy: { at: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapTask));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const body = await parseBody<Partial<Task>>(req);
    if (!body?.unitId || !body?.propertyId || !body?.title || !body?.type || !body?.createdBy) {
      return fail('missing_fields');
    }

    // Resolve the owning operator company from the parent property so the task
    // stays isolated to that tenant. Non-admins may only create tasks on their
    // own company's properties.
    const parent = await prisma.property.findUnique({
      where: { id: body.propertyId },
      select: { companyId: true },
    });
    if (!parent) return fail('property_not_found', 404);
    if (scope && !scope.isAdmin && !scope.isExecutor) {
      if (!scope.companyId || parent.companyId !== scope.companyId) {
        return fail('forbidden', 403);
      }
    }

    // Partnership gate: a cleaning/maintenance task requires the operating
    // company to hold >=1 APPROVED CompanyPartnership of the matching type —
    // full block, not just an empty assignee picker (see lib/partnerships.ts
    // and CompanyPartnership in the schema). Runs for every non-admin caller,
    // including an executor reporting a fault (which spawns a fresh
    // maintenance Task on the OPERATOR's behalf via `parent.companyId`, not
    // `scope.companyId`) — the tenant check above skips executors, but this
    // gate must not, since the rule is about the operator company's task,
    // regardless of who happened to create it.
    if (body.type && isExecutorTaskType(body.type) && scope && !scope.isAdmin) {
      const operatorCompanyId = parent.companyId;
      if (!operatorCompanyId) return fail('no_operating_company', 400);
      const approved = await getApprovedExecutorCompanyIds(operatorCompanyId, body.type);
      if (approved.length === 0) return fail('no_approved_partnership', 403);

      let resolvedAssigneeCompanyId = body.assigneeCompanyId ?? null;
      if (!resolvedAssigneeCompanyId && body.assignedTo) {
        const assignee = await prisma.user.findUnique({
          where: { id: body.assignedTo },
          select: { companyId: true },
        });
        resolvedAssigneeCompanyId = assignee?.companyId ?? null;
      }
      if (resolvedAssigneeCompanyId) {
        if (!approved.includes(resolvedAssigneeCompanyId)) return fail('assignee_not_partner', 403);
      } else if (approved.length === 1) {
        // Sole approved partner and no assignee picked yet -> auto-assign.
        resolvedAssigneeCompanyId = approved[0];
      }
      // Backfill body.assigneeCompanyId (read again just below) — fixes the
      // latent gap where no client ever actually sent it (see Task.
      // assigneeCompanyId's doc comment), as a low-risk side benefit.
      body.assigneeCompanyId = resolvedAssigneeCompanyId ?? undefined;
    }

    // First-hop assignment guard: on a MAINTENANCE report, only admin/operator
    // may set `assignedTo` at creation — a supervisor/worker (or a direct API
    // call bypassing the UI) must submit it unassigned. Mirrors the same rule
    // enforced in PATCH /api/tasks/[id] for post-creation assignment.
    if (body.type === 'maintenance' && body.assignedTo) {
      if (!scope || !isAssignFirstHopRole(scope.role)) {
        return fail('forbidden', 403);
      }
    }

    // companyId = operator owner of the task (the property's company).
    // assigneeCompanyId = executing cleaning/maintenance company (if provided).
    const companyId = parent.companyId ?? null;
    const assigneeCompanyId = body.assigneeCompanyId ?? null;

    const created = await prisma.task.create({
      data: {
        ...(body.id ? { id: body.id } : {}),
        type: body.type,
        unitId: body.unitId,
        propertyId: body.propertyId,
        bookingId: body.bookingId ?? null,
        relatedTaskId: body.relatedTaskId ?? null,
        companyId,
        assigneeCompanyId,
        status: body.status ?? 'new',
        priority: body.priority ?? 'medium',
        title: body.title,
        description: body.description ?? null,
        // Fault classification captured at report time (maintenance only).
        // This used to be dropped here silently — the column was only ever
        // written by the technician's completion PATCH, so a fault type the
        // reporter picked never survived creation.
        faultType: body.faultType ?? null,
        assignedTo: body.assignedTo ?? null,
        assignedCompany: body.assignedCompany ?? null,
        photoReport: body.photoReport ?? [],
        photoBefore: body.photoBefore ?? [],
        photoAfter: body.photoAfter ?? [],
        checklist: (body.checklist ?? []) as object[],
        scheduledDate: body.scheduledDate ? new Date(body.scheduledDate) : new Date(),
        startTime: body.startTime ? new Date(body.startTime) : null,
        endTime: body.endTime ? new Date(body.endTime) : null,
        recurrence:
          body.recurrence && body.recurrence.frequency && body.recurrence.frequency !== 'none'
            ? (body.recurrence as unknown as object)
            : undefined,
        notes: body.notes ?? null,
        createdBy: body.createdBy,
        // Initial audit entry recorded atomically with the task.
        auditLog: {
          create: (body.auditLog ?? []).map((e) => ({
            action: e.action,
            fromStatus: e.fromStatus ?? null,
            toStatus: e.toStatus,
            actorId: e.actorId,
            actorName: e.actorName,
            actorRole: e.actorRole,
            note: e.note ?? null,
          })),
        },
      },
      include: { auditLog: { orderBy: { at: 'asc' } } },
    });

    // ---- Notification side effects (never block the task creation) ----
    // `property.companyId` comes along for the ride: it scopes the broadcasts
    // below to the tenant that owns the unit. `Task.companyId` is NOT used —
    // it is nullable, whereas the property's company is the authoritative
    // owner of the work, and the propertyId is needed for owner visibility.
    const unit = await prisma.unit
      .findUnique({
        where: { id: created.unitId },
        select: {
          unitNumber: true,
          propertyId: true,
          property: { select: { companyId: true } },
        },
      })
      .catch(() => null);
    const unitNumber = unit?.unitNumber;
    const notifyScope = unit ? propertyScope(unit.propertyId, unit.property.companyId) : null;

    // Without a resolvable property there is no tenant to scope the broadcast
    // to, so it is skipped rather than sent to everyone. The assignee's
    // personal notification below is unaffected.
    if (notifyScope) {
      await safeNotify(() =>
        createNotification(
          taskCreatedNotification({
            title: created.title,
            unitNumber,
            taskType: created.type,
            scope: notifyScope,
          }),
        ),
      );
    }

    if (created.assignedTo) {
      await safeNotify(() =>
        createNotification(
          taskAssignedNotification({
            title: created.title,
            assigneeId: created.assignedTo!,
            taskType: created.type,
          }),
        ),
      );
      await notifyWorkerTaskAssignedWhatsApp({
        assigneeId: created.assignedTo,
        title: created.title,
        unitId: created.unitId,
      });
    }

    if (created.type === 'maintenance' && created.priority === 'urgent' && notifyScope) {
      await safeNotify(() =>
        createNotification(
          maintenanceUrgentNotification({ title: created.title, unitNumber, scope: notifyScope }),
        ),
      );
    }

    return ok(mapTask(created), { status: 201 });
  });
}
