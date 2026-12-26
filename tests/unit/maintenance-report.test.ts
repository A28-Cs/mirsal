import { describe, it, expect } from 'vitest';
import {
  isMaintenanceDone,
  matchesStatusFilter,
  filterMaintenanceTasks,
  buildMaintenanceSummary,
  buildMaintenanceReport,
} from '@/lib/reports/maintenance-report';
import type { Task } from '@/types';

/** Minimal Task factory covering the fields the report reads. */
function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't',
    type: 'maintenance',
    unitId: 'u1',
    propertyId: 'p1',
    status: 'new',
    priority: 'medium',
    title: 'عطل',
    scheduledDate: '2026-01-01',
    createdAt: '2026-01-01T08:00:00.000Z',
    createdBy: 'admin',
    ...overrides,
  };
}

describe('isMaintenanceDone', () => {
  it('treats completed and approved as done', () => {
    expect(isMaintenanceDone('completed')).toBe(true);
    expect(isMaintenanceDone('approved')).toBe(true);
  });
  it('treats new/assigned/in_progress as not done', () => {
    expect(isMaintenanceDone('new')).toBe(false);
    expect(isMaintenanceDone('assigned')).toBe(false);
    expect(isMaintenanceDone('in_progress')).toBe(false);
  });
});

describe('matchesStatusFilter', () => {
  it('pending = new + assigned', () => {
    expect(matchesStatusFilter('new', 'pending')).toBe(true);
    expect(matchesStatusFilter('assigned', 'pending')).toBe(true);
    expect(matchesStatusFilter('in_progress', 'pending')).toBe(false);
  });
  it('in_progress bucket', () => {
    expect(matchesStatusFilter('in_progress', 'in_progress')).toBe(true);
    expect(matchesStatusFilter('new', 'in_progress')).toBe(false);
  });
  it('completed = completed + approved', () => {
    expect(matchesStatusFilter('completed', 'completed')).toBe(true);
    expect(matchesStatusFilter('approved', 'completed')).toBe(true);
    expect(matchesStatusFilter('new', 'completed')).toBe(false);
  });
  it('all matches everything', () => {
    expect(matchesStatusFilter('new', 'all')).toBe(true);
    expect(matchesStatusFilter('approved', 'all')).toBe(true);
  });
});

describe('filterMaintenanceTasks', () => {
  const tasks: Task[] = [
    task({ id: 'm1', type: 'maintenance', unitId: 'u1', propertyId: 'p1', status: 'new', createdAt: '2026-01-05T00:00:00Z' }),
    task({ id: 'm2', type: 'maintenance', unitId: 'u2', propertyId: 'p1', status: 'completed', createdAt: '2026-02-10T00:00:00Z' }),
    task({ id: 'm3', type: 'maintenance', unitId: 'u1', propertyId: 'p2', status: 'in_progress', createdAt: '2026-03-01T00:00:00Z' }),
    task({ id: 'c1', type: 'cleaning', unitId: 'u1', propertyId: 'p1', status: 'new', createdAt: '2026-01-05T00:00:00Z' }),
  ];

  it('drops non-maintenance tasks', () => {
    const out = filterMaintenanceTasks(tasks);
    expect(out.map((t) => t.id).sort()).toEqual(['m1', 'm2', 'm3']);
  });

  it('filters by unit', () => {
    const out = filterMaintenanceTasks(tasks, { unitId: 'u1' });
    expect(out.map((t) => t.id).sort()).toEqual(['m1', 'm3']);
  });

  it('filters by property', () => {
    const out = filterMaintenanceTasks(tasks, { propertyId: 'p1' });
    expect(out.map((t) => t.id).sort()).toEqual(['m1', 'm2']);
  });

  it('filters by coarse status bucket', () => {
    expect(filterMaintenanceTasks(tasks, { status: 'completed' }).map((t) => t.id)).toEqual(['m2']);
    expect(filterMaintenanceTasks(tasks, { status: 'in_progress' }).map((t) => t.id)).toEqual(['m3']);
    expect(filterMaintenanceTasks(tasks, { status: 'pending' }).map((t) => t.id)).toEqual(['m1']);
  });

  it('filters by inclusive date range on createdAt', () => {
    const out = filterMaintenanceTasks(tasks, { from: '2026-02-01', to: '2026-02-28' });
    expect(out.map((t) => t.id)).toEqual(['m2']);
  });

  it('combines scope + date + status', () => {
    const out = filterMaintenanceTasks(tasks, { propertyId: 'p1', from: '2026-01-01', status: 'pending' });
    expect(out.map((t) => t.id)).toEqual(['m1']);
  });
});

describe('buildMaintenanceSummary', () => {
  it('counts open/completed/in_progress/pending buckets', () => {
    const tasks: Task[] = [
      task({ id: 'a', status: 'new' }),
      task({ id: 'b', status: 'assigned' }),
      task({ id: 'c', status: 'in_progress' }),
      task({ id: 'd', status: 'completed' }),
      task({ id: 'e', status: 'approved' }),
    ];
    const s = buildMaintenanceSummary(tasks);
    expect(s.total).toBe(5);
    expect(s.completed).toBe(2); // completed + approved
    expect(s.open).toBe(3);
    expect(s.inProgress).toBe(1);
    expect(s.pending).toBe(2); // new + assigned
    expect(s.completionRate).toBe(40);
  });

  it('ignores non-maintenance tasks defensively', () => {
    const s = buildMaintenanceSummary([
      task({ id: 'a', status: 'completed' }),
      task({ id: 'b', type: 'cleaning', status: 'completed' }),
    ]);
    expect(s.total).toBe(1);
  });

  it('computes average response time (created -> start) in hours', () => {
    const s = buildMaintenanceSummary([
      task({
        id: 'a',
        status: 'in_progress',
        createdAt: '2026-01-01T00:00:00Z',
        auditLog: [
          { id: 'e1', action: 'created', toStatus: 'new', actorId: 'x', actorName: 'X', actorRole: 'admin', at: '2026-01-01T00:00:00Z' },
          { id: 'e2', action: 'start', fromStatus: 'assigned', toStatus: 'in_progress', actorId: 'x', actorName: 'X', actorRole: 'admin', at: '2026-01-01T02:00:00Z' },
        ],
      }),
    ]);
    expect(s.avgResponseHours).toBe(2);
  });

  it('computes average resolution time (created -> completedAt) in hours', () => {
    const s = buildMaintenanceSummary([
      task({ id: 'a', status: 'completed', createdAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T05:00:00Z' }),
    ]);
    expect(s.avgResolutionHours).toBe(5);
  });

  it('returns null averages when nothing is measurable', () => {
    const s = buildMaintenanceSummary([task({ id: 'a', status: 'new' })]);
    expect(s.avgResponseHours).toBeNull();
    expect(s.avgResolutionHours).toBeNull();
  });

  it('sums cost and breaks down by fault type', () => {
    const s = buildMaintenanceSummary([
      task({ id: 'a', status: 'completed', cost: 300, faultType: 'electrical' }),
      task({ id: 'b', status: 'approved', cost: 200, faultType: 'electrical' }),
      task({ id: 'c', status: 'new', faultType: 'plumbing' }),
    ]);
    expect(s.totalCost).toBe(500);
    expect(s.byFault.electrical).toBe(2);
    expect(s.byFault.plumbing).toBe(1);
    expect(s.byFault.hvac).toBe(0);
  });
});

describe('buildMaintenanceReport', () => {
  it('filters then summarizes in one call', () => {
    const tasks: Task[] = [
      task({ id: 'm1', unitId: 'u1', status: 'new' }),
      task({ id: 'm2', unitId: 'u2', status: 'completed' }),
    ];
    const { tickets, summary } = buildMaintenanceReport(tasks, { unitId: 'u1' });
    expect(tickets.map((t) => t.id)).toEqual(['m1']);
    expect(summary.total).toBe(1);
    expect(summary.open).toBe(1);
  });
});
