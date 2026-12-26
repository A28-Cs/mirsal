// Derived-data layer for the Operational Task Workspace (/tasks redesign).
//
// Pure, framework-free functions only — no React, no store access. The page
// computes `scopedTasks` (tenant/owner scope, unchanged business logic) and
// hands it here to be decorated, filtered, sorted, and summarized. Every view
// (board/list/table) and the summary cards consume the SAME pipeline output
// so the numbers always agree with what's rendered below them.
//
// `BOARD_COLUMNS`/`columnOfStatus` are moved here verbatim from
// src/app/(dashboard)/tasks/page.tsx (previously module-level consts there) —
// see that file's own history for the original doc comment they carried.

import { Task, TaskStatus, TaskPriority, TaskType, MaintenanceFaultType, Unit, Property, User } from '@/types';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

/**
 * The board groups VIORA's 5 fine-grained statuses into 3 visual columns,
 * matching the reference design. 'completed' keeps its own status internally
 * (an approved task still shows the "تمت ومعتمدة" badge on its card) — only
 * the COLUMN it lives in is coarser than the status.
 */
export type BoardColumnKey = 'pending' | 'in_progress' | 'completed';

export const BOARD_COLUMNS: { key: BoardColumnKey; label: string; statuses: TaskStatus[] }[] = [
  { key: 'pending', label: 'بانتظار البدء', statuses: ['new', 'assigned'] },
  { key: 'in_progress', label: 'قيد التنفيذ', statuses: ['in_progress'] },
  { key: 'completed', label: 'مكتملة', statuses: ['completed', 'approved'] },
];

export const columnOfStatus = (status: TaskStatus): BoardColumnKey =>
  BOARD_COLUMNS.find((c) => c.statuses.includes(status))?.key ?? 'pending';

/** Translation-key maps shared by every status/priority label in the module
 *  (moved here from TaskDetailModal.tsx so StatusBadge and the
 *  modal itself resolve labels identically). */
export const STATUS_KEY: Record<TaskStatus, TranslationKey> = {
  new: 'status.new',
  assigned: 'status.assigned',
  in_progress: 'status.in_progress',
  completed: 'status.completed',
  approved: 'status.approved',
};

export const PRIORITY_KEY: Record<TaskPriority, TranslationKey> = {
  urgent: 'detail.priority.urgent',
  high: 'detail.priority.high',
  medium: 'detail.priority.medium',
  low: 'detail.priority.low',
};

export type TaskViewMode = 'board' | 'list' | 'table';

export type TaskSortKey = 'due' | 'priority' | 'newest' | 'updated';

export type KpiKey = 'total' | 'open' | 'in_progress' | 'done' | 'overdue';

export interface TaskFilters {
  /** Already-debounced, lowercased search text (empty = no filter). */
  q: string;
  /** 'all' | one of the 3 board columns | a specific one of the 5 statuses. */
  status: 'all' | BoardColumnKey | TaskStatus;
  overdueOnly: boolean;
  priority: TaskPriority | 'all';
  /** 'all' | 'unassigned' | a user id. */
  assignee: 'all' | 'unassigned' | string;
  /** 'all' | 'today' | 'week' | a specific YYYY-MM-DD. */
  date: 'all' | 'today' | 'week' | string;
  type: TaskType | 'all';
  /** Maintenance fault classification. Only meaningful while `type` is
   *  'maintenance' (the toolbar hides the control otherwise), but kept as a
   *  plain filter field so the pipeline stays uniform. */
  fault: MaintenanceFaultType | 'all';
}

export const DEFAULT_TASK_FILTERS: TaskFilters = {
  q: '',
  status: 'all',
  overdueOnly: false,
  priority: 'all',
  assignee: 'all',
  date: 'all',
  type: 'all',
  fault: 'all',
};

export interface DecoratedTask {
  task: Task;
  unit?: Unit;
  property?: Property;
  assignee?: User;
  column: BoardColumnKey;
  overdue: boolean;
  /** Lowercased searchable blob: title + description + unit number +
   *  property name + assignee display name. */
  haystack: string;
  /** Last audit entry's `at`, falling back to `createdAt` — used by the
   *  "آخر تحديث" table column and the 'updated' sort. */
  updatedAt: string;
  sourceTaskTitle?: string;
  spawnedCount: number;
}

/** A task is overdue when its scheduled date is in the past AND it hasn't
 *  reached a terminal (completed/approved) status yet. `todayISO` must be a
 *  YYYY-MM-DD string (callers use `useFormat().today()`, which resolves the
 *  user's timezone) — plain string comparison works because both sides share
 *  the same YYYY-MM-DD shape. */
export function isOverdue(task: Task, todayISO: string): boolean {
  if (task.status === 'completed' || task.status === 'approved') return false;
  return task.scheduledDate < todayISO;
}

export function decorateTasks(
  tasks: Task[],
  units: Unit[],
  properties: Property[],
  users: User[],
  todayISO: string,
): DecoratedTask[] {
  return tasks.map((task) => {
    const unit = units.find((u) => u.id === task.unitId);
    const property = unit ? properties.find((p) => p.id === unit.propertyId) : properties.find((p) => p.id === task.propertyId);
    const assignee = task.assignedTo ? users.find((u) => u.id === task.assignedTo) : undefined;
    const assigneeName = assignee ? (assignee.companyName ?? assignee.name) : '';
    const sourceTask = task.relatedTaskId ? tasks.find((t) => t.id === task.relatedTaskId) : undefined;
    const spawnedCount = tasks.filter((t) => t.relatedTaskId === task.id).length;
    const lastAuditAt = (task.auditLog ?? []).reduce<string | undefined>(
      (latest, entry) => (!latest || entry.at > latest ? entry.at : latest),
      undefined,
    );

    const haystack = [task.title, task.description, unit?.unitNumber, property?.nameAr, property?.name, assigneeName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return {
      task,
      unit,
      property: property ?? undefined,
      assignee,
      column: columnOfStatus(task.status),
      overdue: isOverdue(task, todayISO),
      haystack,
      updatedAt: lastAuditAt ?? task.createdAt,
      sourceTaskTitle: sourceTask?.title,
      spawnedCount,
    };
  });
}

function matchesDate(scheduledDate: string, filter: TaskFilters['date'], todayISO: string): boolean {
  if (filter === 'all') return true;
  if (filter === 'today') return scheduledDate === todayISO;
  if (filter === 'week') {
    const today = new Date(`${todayISO}T00:00:00Z`);
    const weekAhead = new Date(today);
    weekAhead.setUTCDate(weekAhead.getUTCDate() + 7);
    const d = new Date(`${scheduledDate}T00:00:00Z`);
    return d >= today && d <= weekAhead;
  }
  // A specific YYYY-MM-DD value.
  return scheduledDate === filter;
}

export function applyFilters(rows: DecoratedTask[], filters: TaskFilters, todayISO: string): DecoratedTask[] {
  const q = filters.q.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.type !== 'all' && row.task.type !== filters.type) return false;
    if (filters.fault !== 'all' && row.task.faultType !== filters.fault) return false;
    if (q && !row.haystack.includes(q)) return false;
    if (filters.priority !== 'all' && row.task.priority !== filters.priority) return false;
    if (filters.assignee === 'unassigned' && row.task.assignedTo) return false;
    if (filters.assignee !== 'all' && filters.assignee !== 'unassigned' && row.task.assignedTo !== filters.assignee) return false;
    if (filters.date !== 'all' && !matchesDate(row.task.scheduledDate, filters.date, todayISO)) return false;
    if (filters.overdueOnly && !row.overdue) return false;
    if (filters.status !== 'all') {
      const matchesColumn = row.column === filters.status;
      const matchesStatus = row.task.status === filters.status;
      if (!matchesColumn && !matchesStatus) return false;
    }
    return true;
  });
}

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function sortTasks(rows: DecoratedTask[], key: TaskSortKey): DecoratedTask[] {
  const sorted = [...rows];
  switch (key) {
    case 'due':
      sorted.sort((a, b) => (a.task.scheduledDate || '9999').localeCompare(b.task.scheduledDate || '9999'));
      break;
    case 'priority':
      sorted.sort((a, b) => {
        const diff = PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority];
        return diff !== 0 ? diff : (a.task.scheduledDate || '9999').localeCompare(b.task.scheduledDate || '9999');
      });
      break;
    case 'newest':
      sorted.sort((a, b) => b.task.createdAt.localeCompare(a.task.createdAt));
      break;
    case 'updated':
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      break;
  }
  return sorted;
}

export function kpiCounts(rows: DecoratedTask[]): Record<KpiKey, number> {
  return {
    total: rows.length,
    open: rows.filter((r) => r.column === 'pending').length,
    in_progress: rows.filter((r) => r.column === 'in_progress').length,
    done: rows.filter((r) => r.column === 'completed').length,
    overdue: rows.filter((r) => r.overdue).length,
  };
}
