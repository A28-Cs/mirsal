import { describe, it, expect } from 'vitest';
import {
  canAssignFirstHop,
  canPerformTransition,
  isAssignFirstHopRole,
} from '@/lib/task-permissions';
import type { Task, User, UserRole } from '@/types';

// A maintenance report's first assignment hop (new → assigned) is restricted
// to admin/operator only — a supervisor or worker must never be able to
// perform it, whether at report-creation time (gated client-side) or via the
// "assign" lifecycle transition (gated here, the single source of truth both
// the UI and the API defer to).

function user(role: UserRole, overrides: Partial<User> = {}): User {
  return {
    id: 'u-test',
    name: 'Test User',
    email: 't@viora.sa',
    phone: '0500000000',
    role,
    createdAt: '2026-08-16',
    isActive: true,
    ...overrides,
  };
}

function maintenanceTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    type: 'maintenance',
    unitId: 'u1',
    propertyId: 'p1',
    status: 'new',
    priority: 'medium',
    title: 'تسريب مياه',
    scheduledDate: '2026-08-16',
    createdAt: '2026-08-16',
    createdBy: 'creator1',
    ...overrides,
  };
}

function cleaningTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't2',
    type: 'cleaning',
    unitId: 'u1',
    propertyId: 'p1',
    status: 'new',
    priority: 'medium',
    title: 'تنظيف عام',
    scheduledDate: '2026-08-16',
    createdAt: '2026-08-16',
    createdBy: 'creator1',
    ...overrides,
  };
}

describe('isAssignFirstHopRole — the bare-role predicate the API routes enforce (POST /api/tasks, PATCH /api/tasks/[id])', () => {
  it('admin and operator: allowed', () => {
    expect(isAssignFirstHopRole('admin')).toBe(true);
    expect(isAssignFirstHopRole('operator')).toBe(true);
  });

  it('every other role: rejected — including a direct API call from a supervisor or worker', () => {
    const disallowed: UserRole[] = [
      'cleaning_supervisor',
      'cleaning_worker',
      'maintenance_supervisor',
      'maintenance_worker',
      'owner',
    ];
    for (const role of disallowed) {
      expect(isAssignFirstHopRole(role)).toBe(false);
    }
  });
});

describe('canAssignFirstHop', () => {
  it('allows an active admin', () => {
    expect(canAssignFirstHop(user('admin'))).toBe(true);
  });

  it('allows an active operator', () => {
    expect(canAssignFirstHop(user('operator'))).toBe(true);
  });

  it('rejects a maintenance_supervisor', () => {
    expect(canAssignFirstHop(user('maintenance_supervisor'))).toBe(false);
  });

  it('rejects a cleaning_supervisor', () => {
    expect(canAssignFirstHop(user('cleaning_supervisor'))).toBe(false);
  });

  it('rejects a maintenance_worker', () => {
    expect(canAssignFirstHop(user('maintenance_worker'))).toBe(false);
  });

  it('rejects an inactive admin', () => {
    expect(canAssignFirstHop(user('admin', { isActive: false }))).toBe(false);
  });

  it('rejects null', () => {
    expect(canAssignFirstHop(null)).toBe(false);
  });
});

describe("canPerformTransition('assign') — maintenance reports restricted to admin/operator", () => {
  it('admin may assign a new maintenance report', () => {
    expect(canPerformTransition(user('admin'), maintenanceTask(), 'assign').allowed).toBe(true);
  });

  it('operator may assign a new maintenance report', () => {
    expect(canPerformTransition(user('operator'), maintenanceTask(), 'assign').allowed).toBe(true);
  });

  it('maintenance_supervisor may NOT assign a new maintenance report (narrower than the generic manager check)', () => {
    const result = canPerformTransition(user('maintenance_supervisor'), maintenanceTask(), 'assign');
    expect(result.allowed).toBe(false);
    expect(result.reasonAr).toBeTruthy();
  });

  it('cleaning_supervisor may NOT assign a maintenance report either', () => {
    expect(canPerformTransition(user('cleaning_supervisor'), maintenanceTask(), 'assign').allowed).toBe(false);
  });

  it('maintenance_worker may NOT assign a maintenance report', () => {
    expect(canPerformTransition(user('maintenance_worker'), maintenanceTask(), 'assign').allowed).toBe(false);
  });

  it('an already-assigned maintenance report cannot be assigned again, even by admin', () => {
    const task = maintenanceTask({ status: 'assigned', assignedTo: 'someone' });
    expect(canPerformTransition(user('admin'), task, 'assign').allowed).toBe(false);
  });
});

describe("canPerformTransition('assign') — cleaning tasks keep the broader manager rule (unchanged)", () => {
  it('a cleaning_supervisor may still assign a new cleaning task', () => {
    expect(canPerformTransition(user('cleaning_supervisor'), cleaningTask(), 'assign').allowed).toBe(true);
  });

  it('admin/operator may also assign a new cleaning task', () => {
    expect(canPerformTransition(user('admin'), cleaningTask(), 'assign').allowed).toBe(true);
    expect(canPerformTransition(user('operator'), cleaningTask(), 'assign').allowed).toBe(true);
  });

  it('a cleaning_worker may not assign a cleaning task', () => {
    expect(canPerformTransition(user('cleaning_worker'), cleaningTask(), 'assign').allowed).toBe(false);
  });

  it('a maintenance_supervisor (wrong trade) may not assign a cleaning task', () => {
    expect(canPerformTransition(user('maintenance_supervisor'), cleaningTask(), 'assign').allowed).toBe(false);
  });
});
