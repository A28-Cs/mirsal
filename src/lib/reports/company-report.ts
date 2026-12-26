// VIORA — company operational report builder.
//
// Pure aggregation helpers that turn a company's raw operational rows (units,
// tasks, bookings) into the numbers the /clients Operational-Report tab shows.
// Kept framework-free so it is unit-testable and reusable by the API route.
//
// A company can appear in two roles on a task:
//   - owning operator  : Task.companyId          (operator companies)
//   - executing crew    : Task.assigneeCompanyId  (cleaning/maintenance companies)
// The report counts tasks where the company is EITHER, so operator, cleaning
// and maintenance companies all get a meaningful picture.

import type { Task, Unit, Booking, TaskStatus, TaskType } from '@/types';

export interface CompanyReportInput {
  units: Pick<Unit, 'id' | 'status'>[];
  tasks: Pick<Task, 'id' | 'type' | 'status' | 'companyId' | 'assigneeCompanyId'>[];
  bookings: Pick<Booking, 'id' | 'status'>[];
}

export interface CompanyReport {
  units: {
    total: number;
    byStatus: Record<Unit['status'], number>;
    occupancyRate: number; // % of units occupied or reserved
  };
  tasks: {
    total: number;
    completed: number; // completed OR approved
    open: number; // everything not yet completed/approved
    completionRate: number; // %
    byStatus: Record<TaskStatus, number>;
    byType: Record<TaskType, number>;
  };
  maintenance: {
    total: number;
    open: number; // maintenance tasks still not completed/approved
    completed: number;
  };
  bookings: {
    total: number;
    active: number; // confirmed or checked_in
  };
}

const UNIT_STATUSES: Unit['status'][] = [
  'available',
  'occupied',
  'reserved',
  'cleaning',
  'maintenance',
];
const TASK_STATUSES: TaskStatus[] = [
  'new',
  'assigned',
  'in_progress',
  'completed',
  'approved',
];
const TASK_TYPES: TaskType[] = ['cleaning', 'maintenance'];

/** A task is "done" once it is completed or approved. */
export function isTaskDone(status: TaskStatus): boolean {
  return status === 'completed' || status === 'approved';
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

export function buildCompanyReport(input: CompanyReportInput): CompanyReport {
  // ---- units ----
  const unitByStatus = Object.fromEntries(
    UNIT_STATUSES.map((s) => [s, 0]),
  ) as Record<Unit['status'], number>;
  for (const u of input.units) {
    unitByStatus[u.status] = (unitByStatus[u.status] ?? 0) + 1;
  }
  const unitTotal = input.units.length;
  const occupied = unitByStatus.occupied + unitByStatus.reserved;

  // ---- tasks ----
  const taskByStatus = Object.fromEntries(
    TASK_STATUSES.map((s) => [s, 0]),
  ) as Record<TaskStatus, number>;
  const taskByType = Object.fromEntries(
    TASK_TYPES.map((t) => [t, 0]),
  ) as Record<TaskType, number>;
  let completed = 0;
  for (const t of input.tasks) {
    taskByStatus[t.status] = (taskByStatus[t.status] ?? 0) + 1;
    taskByType[t.type] = (taskByType[t.type] ?? 0) + 1;
    if (isTaskDone(t.status)) completed += 1;
  }
  const taskTotal = input.tasks.length;
  const open = taskTotal - completed;

  // ---- maintenance breakdown ----
  const maintTasks = input.tasks.filter((t) => t.type === 'maintenance');
  const maintCompleted = maintTasks.filter((t) => isTaskDone(t.status)).length;

  // ---- bookings ----
  const activeBookings = input.bookings.filter(
    (b) => b.status === 'confirmed' || b.status === 'checked_in',
  ).length;

  return {
    units: {
      total: unitTotal,
      byStatus: unitByStatus,
      occupancyRate: pct(occupied, unitTotal),
    },
    tasks: {
      total: taskTotal,
      completed,
      open,
      completionRate: pct(completed, taskTotal),
      byStatus: taskByStatus,
      byType: taskByType,
    },
    maintenance: {
      total: maintTasks.length,
      open: maintTasks.length - maintCompleted,
      completed: maintCompleted,
    },
    bookings: {
      total: input.bookings.length,
      active: activeBookings,
    },
  };
}
