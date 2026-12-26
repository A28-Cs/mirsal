// VIORA — recurring-task expansion engine.
//
// Pure, framework-free helpers that turn a task's recurrence config into the
// concrete DATES it occurs on within a visible window. Used by the calendar to
// render one event per occurrence, and unit-tested in isolation.
//
// Day math is done in UTC to match the calendar's `dayMs`/`msToStr` helpers, so
// occurrences land on the same grid the calendar draws.

import type { Task, TaskRecurrence } from '@/types';

export const DAY_MS = 86_400_000;

/** UTC-midnight ms for a YYYY-MM-DD (or ISO) string. */
export function dayMsOf(date: string): number {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, (d || 1));
}

/** Format a UTC-midnight ms back to YYYY-MM-DD. */
export function msToDateStr(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Is this task actually recurring? */
export function isRecurring(task: Pick<Task, 'recurrence'>): boolean {
  const r = task.recurrence;
  return !!r && r.frequency !== 'none';
}

/**
 * Add one recurrence step to a UTC-midnight ms value.
 *
 * For monthly recurrence we advance from the ORIGINAL start's day-of-month
 * (`anchorDay`) rather than the current (possibly clamped) day, so a Jan-31
 * series lands on Feb-28 → Mar-31 → Apr-30 instead of drifting to the 28th
 * forever after the first short month.
 */
function addStep(
  ms: number,
  freq: TaskRecurrence['frequency'],
  interval: number,
  anchorDay: number,
): number {
  const d = new Date(ms);
  switch (freq) {
    case 'daily':
      return ms + interval * DAY_MS;
    case 'weekly':
      return ms + interval * 7 * DAY_MS;
    case 'monthly': {
      // Advance by whole months from the current month, clamping to the last
      // valid day of the target month using the ORIGINAL anchor day-of-month.
      const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + interval, 1));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(anchorDay, lastDay));
      return target.getTime();
    }
    default:
      return ms;
  }
}

/**
 * Expand a task into the list of occurrence DATE strings (YYYY-MM-DD) that fall
 * within the inclusive window [fromMs, toMs].
 *
 * - Non-recurring tasks yield at most their single `scheduledDate` (if in range).
 * - Recurring tasks step from `scheduledDate` by `frequency`×`interval`, stopping
 *   at `recurrence.until` (inclusive) or when past the window.
 * - A hard cap (default 366 steps) guards against runaway/open-ended configs.
 */
export function occurrencesInRange(
  task: Pick<Task, 'scheduledDate' | 'recurrence'>,
  fromMs: number,
  toMs: number,
  maxOccurrences = 366,
): string[] {
  if (!task.scheduledDate) return [];
  const startMs = dayMsOf(task.scheduledDate);

  if (!isRecurring(task)) {
    return startMs >= fromMs && startMs <= toMs ? [msToDateStr(startMs)] : [];
  }

  const r = task.recurrence!;
  const interval = Math.max(1, r.interval ?? 1);
  const untilMs = r.until ? dayMsOf(r.until) : Infinity;
  const hardEnd = Math.min(toMs, untilMs);

  const out: string[] = [];
  let cur = startMs;
  let guard = 0;
  const anchorDay = new Date(startMs).getUTCDate();

  // Fast-forward cheaply is not trivial for monthly clamping, so we simply step
  // from the start, collecting those that land inside the window.
  while (cur <= hardEnd && guard < maxOccurrences) {
    if (cur >= fromMs) out.push(msToDateStr(cur));
    const next = addStep(cur, r.frequency, interval, anchorDay);
    if (next <= cur) break; // safety: never loop forever
    cur = next;
    guard += 1;
  }
  return out;
}

/**
 * A single materialised occurrence of a (possibly recurring) task on a given
 * day. The `occurrenceDate` is the day it lands on; `isRecurringInstance` marks
 * occurrences that are not the task's original scheduledDate.
 */
export interface TaskOccurrence {
  task: Task;
  occurrenceDate: string; // YYYY-MM-DD
  isRecurringInstance: boolean;
}

/**
 * Expand a list of tasks into per-day occurrences within [fromMs, toMs].
 * Returns a flat list; the calendar groups these by day.
 */
export function expandTaskOccurrences(
  tasks: Task[],
  fromMs: number,
  toMs: number,
): TaskOccurrence[] {
  const out: TaskOccurrence[] = [];
  for (const task of tasks) {
    const dates = occurrencesInRange(task, fromMs, toMs);
    for (const occurrenceDate of dates) {
      out.push({
        task,
        occurrenceDate,
        isRecurringInstance: isRecurring(task) && occurrenceDate !== task.scheduledDate.slice(0, 10),
      });
    }
  }
  return out;
}

/** Human-readable Arabic label for a recurrence (for chips/badges). */
export function recurrenceLabelAr(r: TaskRecurrence | undefined): string | null {
  if (!r || r.frequency === 'none') return null;
  const n = Math.max(1, r.interval ?? 1);
  const every = n > 1 ? `كل ${n} ` : 'كل ';
  switch (r.frequency) {
    case 'daily':
      return n > 1 ? `${every}أيام` : 'يومياً';
    case 'weekly':
      return n > 1 ? `${every}أسابيع` : 'أسبوعياً';
    case 'monthly':
      return n > 1 ? `${every}أشهر` : 'شهرياً';
    default:
      return null;
  }
}
