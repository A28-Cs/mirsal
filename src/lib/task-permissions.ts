// ============================================================================
// Task lifecycle RBAC — single source of truth for "who can do what" on a task.
//
// The task cycle has 5 sequential statuses:
//   new → assigned → in_progress → completed → approved
//
// The core rule (separation of duties) is that the person who EXECUTES a task
// must NOT be the same person who APPROVES it. A cleaning/maintenance worker
// can only work on a task that is assigned to THEM, and can never approve it.
// Assignment and approval belong to supervisors / operator / admin.
// ============================================================================

import { Task, TaskAction, TaskAuditEntry, TaskStatus, TaskType, User, UserRole } from '@/types';

/** A single transition in the task lifecycle. */
export type TaskTransition =
  | 'assign' //      new          → assigned
  | 'start' //       assigned     → in_progress
  | 'complete' //    in_progress  → completed
  | 'approve' //     completed    → approved
  | 'reject'; //     completed    → in_progress (send back to worker)

/** Maps the "next status" forward transition for a given current status. */
export const forwardTransition: Record<TaskStatus, TaskTransition | null> = {
  new: 'assign',
  assigned: 'start',
  in_progress: 'complete',
  completed: 'approve',
  approved: null,
};

/** Resulting status after applying a transition. */
export const transitionTarget: Record<TaskTransition, TaskStatus> = {
  assign: 'assigned',
  start: 'in_progress',
  complete: 'completed',
  approve: 'approved',
  reject: 'in_progress',
};

// ----- Role groups ---------------------------------------------------------

/** Roles that manage/oversee work: they assign and approve. */
const MANAGER_ROLES: UserRole[] = [
  'admin',
  'operator',
  'cleaning_supervisor',
  'maintenance_supervisor',
];

/** Roles that physically execute tasks. */
const WORKER_ROLES: UserRole[] = ['cleaning_worker', 'maintenance_worker'];

/** Does this role manage the given task TYPE (cleaning vs maintenance)? */
function managesTaskType(role: UserRole, type: TaskType): boolean {
  if (role === 'admin' || role === 'operator') return true; // cross-domain
  if (type === 'cleaning') return role === 'cleaning_supervisor';
  if (type === 'maintenance') return role === 'maintenance_supervisor';
  return false;
}

/** Does this role execute the given task TYPE? */
function executesTaskType(role: UserRole, type: TaskType): boolean {
  if (type === 'cleaning') return role === 'cleaning_worker';
  if (type === 'maintenance') return role === 'maintenance_worker';
  return false;
}

export function isManager(role: UserRole): boolean {
  return MANAGER_ROLES.includes(role);
}

export function isWorker(role: UserRole): boolean {
  return WORKER_ROLES.includes(role);
}

/**
 * Role-only check backing `canAssignFirstHop` below — split out so server
 * code that only has a bare role (e.g. `RequestScope.role` in an API route,
 * which has no full `User` to hand in) can apply the exact same rule as the
 * client, rather than re-deriving it inline and risking drift.
 */
export function isAssignFirstHopRole(role: UserRole): boolean {
  return role === 'admin' || role === 'operator';
}

/**
 * Can `user` perform the FIRST assignment hop on a MAINTENANCE report — the
 * initial hand-off from "new" to a maintenance supervisor? Restricted to
 * admin/operator only: unlike the generic manager check, a maintenance (or
 * cleaning) supervisor may never assign a maintenance report, whether at
 * report-creation time or afterward. The second hop (supervisor → technician,
 * see `canDistribute`) is unaffected by this rule.
 */
export function canAssignFirstHop(user: User | null): boolean {
  return !!user && user.isActive && isAssignFirstHopRole(user.role);
}

// ----- Core permission check ----------------------------------------------

export interface PermissionResult {
  /** Whether the user may perform the transition right now. */
  allowed: boolean;
  /** Arabic reason shown when not allowed (or as a hint). */
  reasonAr?: string;
}

/**
 * Can `user` perform `transition` on `task` in its CURRENT state?
 *
 * Rules:
 *  - assign:   manager of the task type. (worker can never assign)
 *  - start:    only the worker the task is assigned to.
 *  - complete: only the assigned worker, and a "after" photo is required.
 *  - approve:  manager of the task type, and NOT the worker who did it
 *              (separation of duties). Worker can never approve.
 *  - reject:   manager of the task type (sends completed task back).
 */
export function canPerformTransition(
  user: User | null,
  task: Task,
  transition: TaskTransition,
): PermissionResult {
  if (!user) {
    return { allowed: false, reasonAr: 'يجب تسجيل الدخول' };
  }
  if (!user.isActive) {
    return { allowed: false, reasonAr: 'الحساب غير مُفعّل' };
  }

  const role = user.role;
  const manages = managesTaskType(role, task.type);
  const executes = executesTaskType(role, task.type);
  const isAssignee = task.assignedTo === user.id;

  switch (transition) {
    case 'assign': {
      if (task.status !== 'new') {
        return { allowed: false, reasonAr: 'المهمة مُسندة بالفعل' };
      }
      // Maintenance reports: only admin/operator may perform this first hop
      // (assign to a supervisor) — narrower than the generic "manager" check,
      // which would otherwise also let a supervisor assign.
      if (task.type === 'maintenance') {
        if (!canAssignFirstHop(user)) {
          return { allowed: false, reasonAr: 'الإسناد من صلاحية الإدارة أو شركة التشغيل فقط' };
        }
        return { allowed: true };
      }
      if (!manages) {
        return { allowed: false, reasonAr: 'الإسناد من صلاحية المشرف فقط' };
      }
      return { allowed: true };
    }

    case 'start': {
      if (task.status !== 'assigned') return { allowed: false };
      if (executes && isAssignee) return { allowed: true };
      if (executes && !isAssignee) {
        return { allowed: false, reasonAr: 'هذه المهمة مُسندة لعامل آخر' };
      }
      return { allowed: false, reasonAr: 'بانتظار العامل لبدء التنفيذ' };
    }

    case 'complete': {
      if (task.status !== 'in_progress') return { allowed: false };
      // WHO may complete: only the assigned worker. The "after" photo is a
      // precondition collected in the completion dialog and enforced at commit
      // time (the dialog won't confirm without it), so it is intentionally NOT
      // checked here — otherwise the worker could never open the dialog.
      if (!(executes && isAssignee)) {
        return { allowed: false, reasonAr: 'بانتظار العامل لإنهاء التنفيذ' };
      }
      return { allowed: true };
    }

    case 'approve': {
      if (task.status !== 'completed') return { allowed: false };
      // Separation of duties: the executor can never approve their own work.
      if (isAssignee) {
        return { allowed: false, reasonAr: 'لا يمكنك اعتماد عملك بنفسك' };
      }
      if (!manages) {
        return { allowed: false, reasonAr: 'الاعتماد من صلاحية المشرف فقط' };
      }
      return { allowed: true };
    }

    case 'reject': {
      if (task.status !== 'completed') return { allowed: false };
      if (isAssignee) {
        return { allowed: false, reasonAr: 'لا يمكنك رفض عملك بنفسك' };
      }
      if (!manages) {
        return { allowed: false, reasonAr: 'الرفض من صلاحية المشرف فقط' };
      }
      return { allowed: true };
    }

    default:
      return { allowed: false };
  }
}

/**
 * The natural "forward" action for a task given its status, plus whether the
 * current user is allowed to perform it. Used to render the main action button.
 */
export function forwardActionFor(
  user: User | null,
  task: Task,
): { transition: TaskTransition; target: TaskStatus; permission: PermissionResult } | null {
  const transition = forwardTransition[task.status];
  if (!transition) return null;
  return {
    transition,
    target: transitionTarget[transition],
    permission: canPerformTransition(user, task, transition),
  };
}

/** Can the user create new tasks / assign during creation? */
export function canCreateTasks(user: User | null): boolean {
  return !!user && user.isActive && isManager(user.role);
}

/**
 * Can `user` hand this task down to one of their workers?
 *
 * The assignment hierarchy is admin/operator → supervisor → worker: a task is
 * first assigned TO a supervisor, who then distributes it. Only the supervisor
 * currently holding the task may distribute it, and only while it is still
 * `assigned` (once a worker has started, reassigning would discard their work).
 */
export function canDistribute(user: User | null, task: Task): PermissionResult {
  if (!user || !user.isActive) return { allowed: false };
  if (task.status !== 'assigned') return { allowed: false };
  if (user.role !== supervisorRoleForTaskType(task.type)) return { allowed: false };
  if (task.assignedTo !== user.id) {
    return { allowed: false, reasonAr: 'المهمة مُسندة لمشرف آخر' };
  }
  return { allowed: true };
}

// The two role mappings below decide which trade owns a task type. Cleaning
// tasks go to the cleaning crew; maintenance AND every other category (general
// plus admin-defined custom ones) fall to the maintenance crew, matching the
// assignable pool the task-creation forms have always offered.
export function supervisorRoleForTaskType(type: TaskType): UserRole {
  return type === 'cleaning' ? 'cleaning_supervisor' : 'maintenance_supervisor';
}

/** The worker role that executes a given task type, for the distribute picker. */
export function workerRoleForTaskType(type: TaskType): UserRole {
  return type === 'cleaning' ? 'cleaning_worker' : 'maintenance_worker';
}

/** Arabic label for each transition's action button. */
export const transitionLabelAr: Record<TaskTransition, string> = {
  assign: 'إسناد المهمة',
  start: 'بدء التنفيذ',
  complete: 'إنهاء المهمة',
  approve: 'اعتماد',
  reject: 'إعادة للعامل',
};

/** Arabic label for each audit action (used to render the timeline). */
export const actionLabelAr: Record<TaskAction, string> = {
  created: 'إنشاء المهمة',
  assign: 'تم الإسناد',
  start: 'بدء التنفيذ',
  complete: 'إنهاء المهمة',
  approve: 'اعتماد المهمة',
  reject: 'إعادة للعامل',
  note: 'ملاحظة',
};

/**
 * Build an immutable audit entry for a lifecycle action. The actor's name and
 * role are cached so the history stays accurate even if the user later changes.
 */
export function buildAuditEntry(
  actor: User,
  action: TaskAction,
  toStatus: TaskStatus,
  fromStatus?: TaskStatus,
  note?: string,
): TaskAuditEntry {
  return {
    id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    action,
    fromStatus,
    toStatus,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    at: new Date().toISOString(),
    note,
  };
}
