// VIORA — unit tests for the tasks module's derived-data pipeline
// (src/lib/tasks/derive.ts): the pure decorate/filter/sort/summarize layer
// behind the Operational Task Workspace redesign (board/list/table + KPIs).

import { describe, it, expect } from 'vitest';
import {
  BOARD_COLUMNS,
  columnOfStatus,
  isOverdue,
  decorateTasks,
  applyFilters,
  sortTasks,
  kpiCounts,
  DEFAULT_TASK_FILTERS,
  type TaskFilters,
} from '@/lib/tasks/derive';
import type { Task, Unit, Property, User } from '@/types';

function task(partial: Partial<Task>): Task {
  return {
    id: partial.id ?? 't1',
    type: partial.type ?? 'cleaning',
    unitId: partial.unitId ?? 'u1',
    propertyId: partial.propertyId ?? 'p1',
    status: partial.status ?? 'new',
    priority: partial.priority ?? 'medium',
    title: partial.title ?? 'مهمة',
    scheduledDate: partial.scheduledDate ?? '2026-08-15',
    createdBy: partial.createdBy ?? 'admin',
    createdAt: partial.createdAt ?? '2026-08-01T00:00:00.000Z',
    ...partial,
  } as Task;
}

const TODAY = '2026-08-19';

describe('columnOfStatus / BOARD_COLUMNS', () => {
  it('groups new+assigned into pending', () => {
    expect(columnOfStatus('new')).toBe('pending');
    expect(columnOfStatus('assigned')).toBe('pending');
  });
  it('keeps in_progress on its own column', () => {
    expect(columnOfStatus('in_progress')).toBe('in_progress');
  });
  it('groups completed+approved into completed', () => {
    expect(columnOfStatus('completed')).toBe('completed');
    expect(columnOfStatus('approved')).toBe('completed');
  });
  it('has exactly 3 columns', () => {
    expect(BOARD_COLUMNS.map((c) => c.key)).toEqual(['pending', 'in_progress', 'completed']);
  });
});

describe('isOverdue', () => {
  it('false when scheduledDate is today or in the future', () => {
    expect(isOverdue(task({ scheduledDate: TODAY, status: 'new' }), TODAY)).toBe(false);
    expect(isOverdue(task({ scheduledDate: '2026-08-20', status: 'new' }), TODAY)).toBe(false);
  });
  it('true when scheduledDate is in the past and status is not terminal', () => {
    expect(isOverdue(task({ scheduledDate: '2026-08-10', status: 'new' }), TODAY)).toBe(true);
    expect(isOverdue(task({ scheduledDate: '2026-08-10', status: 'assigned' }), TODAY)).toBe(true);
    expect(isOverdue(task({ scheduledDate: '2026-08-10', status: 'in_progress' }), TODAY)).toBe(true);
  });
  it('false once completed or approved, even if scheduledDate is in the past', () => {
    expect(isOverdue(task({ scheduledDate: '2026-08-10', status: 'completed' }), TODAY)).toBe(false);
    expect(isOverdue(task({ scheduledDate: '2026-08-10', status: 'approved' }), TODAY)).toBe(false);
  });
  it('boundary: the day before today is overdue, the day of today is not', () => {
    expect(isOverdue(task({ scheduledDate: '2026-08-18', status: 'new' }), TODAY)).toBe(true);
    expect(isOverdue(task({ scheduledDate: '2026-08-19', status: 'new' }), TODAY)).toBe(false);
  });
});

const units: Unit[] = [
  { id: 'u1', propertyId: 'p1', unitNumber: '101', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 100, images: [] },
];
const properties: Property[] = [
  { id: 'p1', name: 'Test', nameAr: 'عقار تجريبي', address: '', city: '', type: 'apartment', ownerId: 'o1', totalUnits: 1, createdAt: '2026-01-01T00:00:00.000Z' },
];
const users: User[] = [
  { id: 'w1', name: 'عامل', email: 'w1@x.com', phone: '', role: 'cleaning_worker', createdAt: '2026-01-01T00:00:00.000Z', isActive: true },
];

describe('decorateTasks', () => {
  it('resolves unit/property/assignee and computes overdue + column', () => {
    const [row] = decorateTasks(
      [task({ id: 't1', unitId: 'u1', assignedTo: 'w1', scheduledDate: '2026-08-10', status: 'assigned' })],
      units,
      properties,
      users,
      TODAY,
    );
    expect(row.unit?.unitNumber).toBe('101');
    expect(row.property?.nameAr).toBe('عقار تجريبي');
    expect(row.assignee?.id).toBe('w1');
    expect(row.overdue).toBe(true);
    expect(row.column).toBe('pending');
  });

  it('haystack includes title, unit number and property name (lowercased)', () => {
    const [row] = decorateTasks(
      [task({ title: 'تنظيف شامل', unitId: 'u1' })],
      units,
      properties,
      users,
      TODAY,
    );
    expect(row.haystack).toContain('تنظيف شامل');
    expect(row.haystack).toContain('101');
  });

  it('counts spawned tasks and resolves the source task title', () => {
    const source = task({ id: 'src', title: 'مهمة أصلية' });
    const spawned = task({ id: 'child', relatedTaskId: 'src' });
    const rows = decorateTasks([source, spawned], units, properties, users, TODAY);
    expect(rows.find((r) => r.task.id === 'src')!.spawnedCount).toBe(1);
    expect(rows.find((r) => r.task.id === 'child')!.sourceTaskTitle).toBe('مهمة أصلية');
  });

  it('updatedAt falls back to createdAt when there is no audit log', () => {
    const [row] = decorateTasks([task({ createdAt: '2026-08-01T00:00:00.000Z' })], units, properties, users, TODAY);
    expect(row.updatedAt).toBe('2026-08-01T00:00:00.000Z');
  });

  it('updatedAt is the latest audit entry timestamp when present', () => {
    const [row] = decorateTasks(
      [
        task({
          createdAt: '2026-08-01T00:00:00.000Z',
          auditLog: [
            { id: 'a1', action: 'created', toStatus: 'new', actorId: 'u', actorName: 'x', actorRole: 'admin', at: '2026-08-02T00:00:00.000Z' },
            { id: 'a2', action: 'assign', toStatus: 'assigned', actorId: 'u', actorName: 'x', actorRole: 'admin', at: '2026-08-05T00:00:00.000Z' },
          ],
        }),
      ],
      units,
      properties,
      users,
      TODAY,
    );
    expect(row.updatedAt).toBe('2026-08-05T00:00:00.000Z');
  });
});

describe('applyFilters', () => {
  const rows = decorateTasks(
    [
      task({ id: 't1', title: 'تنظيف الاستقبال', type: 'cleaning', priority: 'urgent', assignedTo: 'w1', scheduledDate: '2026-08-10', status: 'new' }),
      task({ id: 't2', title: 'صيانة مكيف', type: 'maintenance', priority: 'low', scheduledDate: TODAY, status: 'in_progress' }),
      task({ id: 't3', title: 'تنظيف المسبح', type: 'cleaning', priority: 'medium', scheduledDate: '2026-08-25', status: 'completed' }),
    ],
    units,
    properties,
    users,
    TODAY,
  );

  const filters = (over: Partial<TaskFilters>): TaskFilters => ({ ...DEFAULT_TASK_FILTERS, ...over });

  it('no filters returns everything', () => {
    expect(applyFilters(rows, filters({}), TODAY)).toHaveLength(3);
  });
  it('filters by search text against the haystack', () => {
    expect(applyFilters(rows, filters({ q: 'مسبح' }), TODAY).map((r) => r.task.id)).toEqual(['t3']);
  });
  it('filters by type', () => {
    expect(applyFilters(rows, filters({ type: 'maintenance' }), TODAY).map((r) => r.task.id)).toEqual(['t2']);
  });
  it('filters by priority', () => {
    expect(applyFilters(rows, filters({ priority: 'urgent' }), TODAY).map((r) => r.task.id)).toEqual(['t1']);
  });
  it('filters unassigned vs a specific assignee', () => {
    expect(applyFilters(rows, filters({ assignee: 'w1' }), TODAY).map((r) => r.task.id)).toEqual(['t1']);
    expect(applyFilters(rows, filters({ assignee: 'unassigned' }), TODAY).map((r) => r.task.id).sort()).toEqual(['t2', 't3']);
  });
  it('filters by board column and by exact status', () => {
    expect(applyFilters(rows, filters({ status: 'pending' }), TODAY).map((r) => r.task.id)).toEqual(['t1']);
    expect(applyFilters(rows, filters({ status: 'in_progress' }), TODAY).map((r) => r.task.id)).toEqual(['t2']);
  });
  it('filters overdueOnly', () => {
    expect(applyFilters(rows, filters({ overdueOnly: true }), TODAY).map((r) => r.task.id)).toEqual(['t1']);
  });
  it('filters by date=today', () => {
    expect(applyFilters(rows, filters({ date: 'today' }), TODAY).map((r) => r.task.id)).toEqual(['t2']);
  });
  it('filters by date=week (next 7 days inclusive)', () => {
    // t2 = today, t3 = today+6 (within the window); t1 = today-9 (in the past, excluded).
    expect(applyFilters(rows, filters({ date: 'week' }), TODAY).map((r) => r.task.id).sort()).toEqual(['t2', 't3']);
  });
  it('combines multiple filters with AND semantics', () => {
    expect(applyFilters(rows, filters({ type: 'cleaning', status: 'completed' }), TODAY).map((r) => r.task.id)).toEqual(['t3']);
  });
});

describe('sortTasks', () => {
  const rows = decorateTasks(
    [
      task({ id: 'a', scheduledDate: '2026-08-20', priority: 'low', createdAt: '2026-08-01T00:00:00.000Z' }),
      task({ id: 'b', scheduledDate: '2026-08-10', priority: 'urgent', createdAt: '2026-08-03T00:00:00.000Z' }),
      task({ id: 'c', scheduledDate: '2026-08-15', priority: 'medium', createdAt: '2026-08-02T00:00:00.000Z' }),
    ],
    units,
    properties,
    users,
    TODAY,
  );

  it('due: ascending scheduledDate', () => {
    expect(sortTasks(rows, 'due').map((r) => r.task.id)).toEqual(['b', 'c', 'a']);
  });
  it('priority: urgent first, ties broken by due date', () => {
    expect(sortTasks(rows, 'priority').map((r) => r.task.id)).toEqual(['b', 'c', 'a']);
  });
  it('newest: descending createdAt', () => {
    expect(sortTasks(rows, 'newest').map((r) => r.task.id)).toEqual(['b', 'c', 'a']);
  });
  it('updated: descending updatedAt (falls back to createdAt)', () => {
    expect(sortTasks(rows, 'updated').map((r) => r.task.id)).toEqual(['b', 'c', 'a']);
  });
  it('does not mutate the input array', () => {
    const copy = [...rows];
    sortTasks(rows, 'due');
    expect(rows).toEqual(copy);
  });
});

describe('kpiCounts', () => {
  it('sums total/open/in_progress/done/overdue from the given rows', () => {
    const rows = decorateTasks(
      [
        task({ id: 't1', status: 'new', scheduledDate: '2026-08-10' }), // pending, overdue
        task({ id: 't2', status: 'assigned', scheduledDate: TODAY }), // pending, not overdue
        task({ id: 't3', status: 'in_progress', scheduledDate: TODAY }),
        task({ id: 't4', status: 'completed', scheduledDate: '2026-08-01' }), // completed, never overdue
        task({ id: 't5', status: 'approved', scheduledDate: '2026-08-01' }),
      ],
      units,
      properties,
      users,
      TODAY,
    );
    const counts = kpiCounts(rows);
    expect(counts).toEqual({ total: 5, open: 2, in_progress: 1, done: 2, overdue: 1 });
  });

  it('counts always add up: open+in_progress+done === total', () => {
    const rows = decorateTasks(
      [task({ id: 't1', status: 'new' }), task({ id: 't2', status: 'in_progress' }), task({ id: 't3', status: 'approved' })],
      units,
      properties,
      users,
      TODAY,
    );
    const counts = kpiCounts(rows);
    expect(counts.open + counts.in_progress + counts.done).toBe(counts.total);
  });
});
