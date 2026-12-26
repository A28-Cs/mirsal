// VIORA — maintenance-tickets report builder.
//
// Pure, framework-free aggregation over maintenance tickets (Task rows with
// type === 'maintenance'). Turns raw task rows into the numbers surfaced by:
//   • the consolidated per-unit Maintenance History screen, and
//   • the maintenance section of the general /reports page.
//
// Kept dependency-free so it is unit-testable and reusable by both the client
// pages and any future API route. The "reporting engine" requirement — query
// maintenance tickets by DATE RANGE and PROPERTY/UNIT IDs, and filter by
// STATUS — is implemented here in `filterMaintenanceTasks`, so both the screen
// and the report share one canonical filter + aggregation path.

import type { Task, TaskStatus, MaintenanceFaultType } from '@/types';

/** A maintenance ticket is "done" once it is completed or approved. */
export function isMaintenanceDone(status: TaskStatus): boolean {
  return status === 'completed' || status === 'approved';
}

/**
 * Coarse admin-facing status buckets requested by the spec
 * ("pending, in-progress, completed"). The five raw task statuses map onto
 * three buckets so the report filter stays simple for operators.
 */
export type MaintenanceStatusFilter =
  | 'all'
  | 'pending' // new + assigned  (not yet being worked on)
  | 'in_progress' // in_progress
  | 'completed'; // completed + approved

/** Does a raw task status fall into the given coarse bucket? */
export function matchesStatusFilter(
  status: TaskStatus,
  filter: MaintenanceStatusFilter,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'pending':
      return status === 'new' || status === 'assigned';
    case 'in_progress':
      return status === 'in_progress';
    case 'completed':
      return isMaintenanceDone(status);
    default:
      return true;
  }
}

export interface MaintenanceFilter {
  /** Inclusive ISO date (yyyy-mm-dd or full ISO). Tickets created on/after this are kept. */
  from?: string;
  /** Inclusive ISO date. Tickets created on/before end-of-day are kept. */
  to?: string;
  /** Restrict to a single property. */
  propertyId?: string;
  /** Restrict to a single unit. */
  unitId?: string;
  /** Coarse status bucket. */
  status?: MaintenanceStatusFilter;
}

/** Parse a yyyy-mm-dd (or ISO) boundary; returns undefined when blank/invalid. */
function boundary(value: string | undefined, endOfDay: boolean): number | undefined {
  if (!value) return undefined;
  const d = new Date(endOfDay && value.length <= 10 ? `${value}T23:59:59.999` : value);
  const ms = d.getTime();
  return Number.isNaN(ms) ? undefined : ms;
}

/**
 * The canonical maintenance query: keep only maintenance tickets that match the
 * supplied date range, property/unit scope, and status bucket. Non-maintenance
 * tasks are always dropped, so callers may pass the whole task list.
 */
export function filterMaintenanceTasks(
  tasks: Task[],
  filter: MaintenanceFilter = {},
): Task[] {
  const fromMs = boundary(filter.from, false);
  const toMs = boundary(filter.to, true);
  const statusFilter = filter.status ?? 'all';

  return tasks.filter((t) => {
    if (t.type !== 'maintenance') return false;
    if (filter.propertyId && t.propertyId !== filter.propertyId) return false;
    if (filter.unitId && t.unitId !== filter.unitId) return false;
    if (!matchesStatusFilter(t.status, statusFilter)) return false;
    if (fromMs !== undefined || toMs !== undefined) {
      const createdMs = new Date(t.createdAt).getTime();
      if (Number.isNaN(createdMs)) return false;
      if (fromMs !== undefined && createdMs < fromMs) return false;
      if (toMs !== undefined && createdMs > toMs) return false;
    }
    return true;
  });
}

const TASK_STATUSES: TaskStatus[] = [
  'new',
  'assigned',
  'in_progress',
  'completed',
  'approved',
];
const FAULT_TYPES: MaintenanceFaultType[] = [
  'electrical',
  'plumbing',
  'hvac',
  'structural',
  'appliance',
  'other',
];

export interface MaintenanceSummary {
  /** Total maintenance tickets matching the filter. */
  total: number;
  /** Not yet completed/approved (new + assigned + in_progress). */
  open: number;
  /** Completed OR approved. */
  completed: number;
  /** Currently being worked on. */
  inProgress: number;
  /** Awaiting start (new + assigned). */
  pending: number;
  /** completed / total as a percentage. */
  completionRate: number;
  /**
   * Average response time in HOURS = created → first "start"/in_progress
   * transition, averaged over tickets that have started. Falls back gracefully
   * (returns null) when no ticket has enough data to measure.
   */
  avgResponseHours: number | null;
  /**
   * Average resolution time in HOURS = created → completedAt, averaged over
   * completed tickets. null when none are measurable.
   */
  avgResolutionHours: number | null;
  /** Total repair cost (SAR) across matching tickets with a recorded cost. */
  totalCost: number;
  /** Counts per raw task status. */
  byStatus: Record<TaskStatus, number>;
  /** Counts per fault type (only tickets that carry a faultType). */
  byFault: Record<MaintenanceFaultType, number>;
}

/**
 * When did this ticket first start being worked on? Prefer the audit log's
 * first transition INTO in_progress (action 'start'); otherwise, if the ticket
 * is already past 'new'/'assigned', we cannot know precisely, so return null.
 */
function startedAt(task: Task): number | null {
  const entry = task.auditLog?.find(
    (e) => e.action === 'start' || e.toStatus === 'in_progress',
  );
  if (entry) {
    const ms = new Date(entry.at).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function createdMs(task: Task): number | null {
  const ms = new Date(task.createdAt).getTime();
  return Number.isNaN(ms) ? null : ms;
}

const HOUR = 1000 * 60 * 60;

/** Average of a list of positive durations (ms) expressed in hours, rounded to 1 dp. */
function avgHours(durations: number[]): number | null {
  const valid = durations.filter((d) => d > 0);
  if (valid.length === 0) return null;
  const meanMs = valid.reduce((s, d) => s + d, 0) / valid.length;
  return Math.round((meanMs / HOUR) * 10) / 10;
}

/**
 * Build the maintenance summary from a set of tickets. Caller is expected to
 * pass tickets ALREADY filtered via `filterMaintenanceTasks` (or the raw list —
 * non-maintenance rows are ignored defensively).
 */
export function buildMaintenanceSummary(tasks: Task[]): MaintenanceSummary {
  const tickets = tasks.filter((t) => t.type === 'maintenance');

  const byStatus = Object.fromEntries(
    TASK_STATUSES.map((s) => [s, 0]),
  ) as Record<TaskStatus, number>;
  const byFault = Object.fromEntries(
    FAULT_TYPES.map((f) => [f, 0]),
  ) as Record<MaintenanceFaultType, number>;

  let completed = 0;
  let inProgress = 0;
  let pending = 0;
  let totalCost = 0;
  const responseDurations: number[] = [];
  const resolutionDurations: number[] = [];

  for (const t of tickets) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    if (t.faultType) byFault[t.faultType] = (byFault[t.faultType] ?? 0) + 1;

    if (isMaintenanceDone(t.status)) completed += 1;
    else if (t.status === 'in_progress') inProgress += 1;
    else pending += 1; // new + assigned

    if (typeof t.cost === 'number' && !Number.isNaN(t.cost)) totalCost += t.cost;

    const created = createdMs(t);
    if (created !== null) {
      const started = startedAt(t);
      if (started !== null) responseDurations.push(started - created);
      if (t.completedAt) {
        const done = new Date(t.completedAt).getTime();
        if (!Number.isNaN(done)) resolutionDurations.push(done - created);
      }
    }
  }

  const total = tickets.length;
  const open = total - completed;

  return {
    total,
    open,
    completed,
    inProgress,
    pending,
    completionRate: total > 0 ? Math.round((completed / total) * 100) : 0,
    avgResponseHours: avgHours(responseDurations),
    avgResolutionHours: avgHours(resolutionDurations),
    totalCost: Math.round(totalCost),
    byStatus,
    byFault,
  };
}

/**
 * Convenience: filter + summarize in one call, for callers that just want the
 * numbers for a given scope/date-range/status.
 */
export function buildMaintenanceReport(
  tasks: Task[],
  filter: MaintenanceFilter = {},
): { tickets: Task[]; summary: MaintenanceSummary } {
  const tickets = filterMaintenanceTasks(tasks, filter);
  return { tickets, summary: buildMaintenanceSummary(tickets) };
}
