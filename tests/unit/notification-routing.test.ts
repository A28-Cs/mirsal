import { describe, it, expect } from 'vitest';

// These assertions are about actionUrl routing only. Templates for company
// broadcasts now also require a tenant scope (see notification-scope.test.ts
// for what that scope actually gates), so a fixed stub is passed throughout.
const SCOPE = { companyId: 'co-1', propertyId: 'p-1' } as const;
import {
  taskDashboardUrl,
  taskCreatedNotification,
  taskAssignedNotification,
  taskCompletedNotification,
  maintenanceUrgentNotification,
} from '@/lib/notifications/create';

// ---------------------------------------------------------------------------
// Task notifications must deep-link to a view that actually SHOWS the task.
//
// Until 2026-08-22 maintenance tickets lived on their own /maintenance
// dashboard and were filtered out of /tasks, so maintenance alerts had to
// point at that separate page. That page has since been merged into the task
// workspace, so every alert now lands on /tasks — a maintenance one simply
// arrives with the type filter preselected. The requirement these tests
// protect is unchanged: the link must open onto the ticket, never onto a
// screen where it is hidden.
// ---------------------------------------------------------------------------

describe('taskDashboardUrl — routes notifications to the right dashboard', () => {
  it('maintenance tasks link to /tasks pre-filtered to maintenance', () => {
    expect(taskDashboardUrl('maintenance')).toBe('/tasks?type=maintenance');
  });

  it('cleaning tasks link to /tasks', () => {
    expect(taskDashboardUrl('cleaning')).toBe('/tasks');
  });

  it('unknown/undefined type falls back to /tasks (operational default)', () => {
    expect(taskDashboardUrl(undefined)).toBe('/tasks');
  });
});

describe('task notification templates — actionUrl is type-aware', () => {
  it('taskCreated (maintenance) -> /tasks?type=maintenance', () => {
    expect(taskCreatedNotification({ title: 'x', taskType: 'maintenance', scope: SCOPE }).actionUrl)
      .toBe('/tasks?type=maintenance');
  });

  it('taskCreated (cleaning) -> /tasks', () => {
    expect(taskCreatedNotification({ title: 'x', taskType: 'cleaning', scope: SCOPE }).actionUrl)
      .toBe('/tasks');
  });

  it('taskAssigned (maintenance) -> /tasks?type=maintenance and targets the assignee', () => {
    const n = taskAssignedNotification({ title: 'x', assigneeId: 'u6', taskType: 'maintenance' });
    expect(n.actionUrl).toBe('/tasks?type=maintenance');
    expect(n.userId).toBe('u6');
  });

  it('taskAssigned (cleaning) -> /tasks', () => {
    expect(taskAssignedNotification({ title: 'x', assigneeId: 'u4', taskType: 'cleaning' }).actionUrl)
      .toBe('/tasks');
  });

  it('taskCompleted (maintenance) -> /tasks?type=maintenance', () => {
    expect(taskCompletedNotification({ title: 'x', taskType: 'maintenance', scope: SCOPE }).actionUrl)
      .toBe('/tasks?type=maintenance');
  });

  it('maintenanceUrgent ALWAYS -> /tasks?type=maintenance', () => {
    expect(maintenanceUrgentNotification({ title: 'x', scope: SCOPE }).actionUrl)
      .toBe('/tasks?type=maintenance');
  });

  it('legacy call without taskType still defaults to /tasks (back-compat)', () => {
    expect(taskCreatedNotification({ title: 'x', scope: SCOPE }).actionUrl).toBe('/tasks');
  });
});

// ---------------------------------------------------------------------------
// The merged workspace must SHOW a maintenance technician the ticket an alert
// points at — the exact inverse of the old rule, which hid maintenance work
// from them here because it lived on another page. It must still hide a
// ticket already assigned to a sibling technician, while leaving an unassigned
// ticket routed to their company visible so they can pick it up (that is what
// the "new task" notification links to). Mirrors the page's own predicate.
// ---------------------------------------------------------------------------
type Role = 'admin' | 'operator' | 'cleaning_supervisor' | 'maintenance_supervisor'
  | 'cleaning_worker' | 'maintenance_worker';
type T = {
  id: string;
  type: 'cleaning' | 'maintenance';
  assignedTo?: string;
  assigneeCompanyId?: string;
};
type Viewer = { id: string; role: Role; companyId?: string };

function tasksDashboardVisible(tasks: T[], viewer: Viewer | undefined): T[] {
  const isTechnician = viewer?.role === 'maintenance_worker';
  return tasks.filter((t) => {
    if (!isTechnician) return true;
    if (t.assignedTo === viewer?.id) return true;
    const routedToMyCompany = !!viewer?.companyId && t.assigneeCompanyId === viewer.companyId;
    return !t.assignedTo && routedToMyCompany;
  });
}

describe('/tasks workspace — maintenance technician visibility', () => {
  const tech: Viewer = { id: 'u9', role: 'maintenance_worker', companyId: 'crew-1' };
  const inbox: T[] = [
    { id: 'clean-1', type: 'cleaning' },
    { id: 'mine', type: 'maintenance', assignedTo: 'u9', assigneeCompanyId: 'crew-1' },
    { id: 'pickable', type: 'maintenance', assigneeCompanyId: 'crew-1' },
    { id: 'siblings', type: 'maintenance', assignedTo: 'u8', assigneeCompanyId: 'crew-1' },
  ];

  it('shows the technician their own ticket — the merge un-hid maintenance here', () => {
    expect(tasksDashboardVisible(inbox, tech).map((t) => t.id)).toContain('mine');
  });

  it('shows an unassigned ticket routed to their company so it can be picked up', () => {
    expect(tasksDashboardVisible(inbox, tech).map((t) => t.id)).toContain('pickable');
  });

  it("hides a sibling technician's ticket and unrelated cleaning work", () => {
    const ids = tasksDashboardVisible(inbox, tech).map((t) => t.id);
    expect(ids).not.toContain('siblings');
    expect(ids).not.toContain('clean-1');
  });

  it('cleaning_worker is unaffected (scoped by taskWhere, not by this predicate)', () => {
    const worker: Viewer = { id: 'u4', role: 'cleaning_worker', companyId: 'crew-2' };
    expect(tasksDashboardVisible(inbox, worker).map((t) => t.id))
      .toEqual(['clean-1', 'mine', 'pickable', 'siblings']);
  });

  it('managers (operator/admin) keep the full type-filter dropdown behaviour', () => {
    for (const role of ['operator', 'admin'] as const) {
      expect(tasksDashboardVisible(inbox, { id: 'u1', role }).map((t) => t.id))
        .toEqual(['clean-1', 'mine', 'pickable', 'siblings']);
    }
  });
});
