import { describe, it, expect } from 'vitest';
import type { Task, User } from '@/types';

// ---------------------------------------------------------------------------
// Regression tests for the maintenance-dashboard "my tickets / logs" filter.
//
// The dashboard (src/app/(dashboard)/maintenance/page.tsx) narrows the visible
// list for a maintenance_worker to tickets SPECIFICALLY assigned to them. This
// file re-implements that exact predicate as a pure function so the isolation
// rule stays regression-protected without needing to render the component.
//
// IMPORTANT: this is a *view* filter (Req 7 — track my logs). It must NOT be
// confused with ticket INTAKE (Req 1). Intake is handled server-side by
// taskWhere ({ OR: [{ assigneeCompanyId }, { assignedTo }] }); company-routed
// tickets still arrive in `tasks`, they are just hidden from a technician's
// personal dashboard view until assigned to them.
// ---------------------------------------------------------------------------

/** Mirrors the `maintenanceTasks` predicate in the dashboard page. */
function visibleTickets(
  tasks: Task[],
  currentUser: User | null,
  filterPriority: Task['priority'] | 'all' = 'all',
): Task[] {
  const isTechnicianScope = currentUser?.role === 'maintenance_worker';
  const isVisibleToTechnician = (t: Task): boolean => {
    if (!isTechnicianScope) return true;
    if (t.assignedTo === currentUser?.id) return true; // (1) my assignment
    const myCompany = currentUser?.companyId;
    const routedToMyCompany =
      !!myCompany && (t.assigneeCompanyId === myCompany || t.assignedCompany === myCompany);
    const isUnassigned = !t.assignedTo;
    return isUnassigned && routedToMyCompany; // (2) unassigned, my company
  };
  return tasks.filter((t) => {
    const isMaintenanceType = t.type === 'maintenance';
    const matchesPriority = filterPriority === 'all' || t.priority === filterPriority;
    return isMaintenanceType && matchesPriority && isVisibleToTechnician(t);
  });
}

function task(partial: Partial<Task>): Task {
  return {
    id: partial.id ?? 't',
    type: partial.type ?? 'maintenance',
    unitId: partial.unitId ?? 'unit1',
    propertyId: partial.propertyId ?? 'p1',
    status: partial.status ?? 'assigned',
    priority: partial.priority ?? 'medium',
    title: partial.title ?? 'صيانة',
    scheduledDate: partial.scheduledDate ?? '2026-06-20',
    createdAt: partial.createdAt ?? '2026-06-19',
    createdBy: partial.createdBy ?? 'u5',
    assignedTo: partial.assignedTo,
    assignedCompany: partial.assignedCompany,
    assigneeCompanyId: partial.assigneeCompanyId,
  } as Task;
}

function user(partial: Partial<User>): User {
  return {
    id: partial.id ?? 'u6',
    name: partial.name ?? 'عبدالله الحربي',
    email: partial.email ?? 'tech@viora.sa',
    role: partial.role ?? 'maintenance_worker',
    companyId: partial.companyId ?? 'c3',
    createdAt: '2024-02-01',
    isActive: partial.isActive ?? true,
  } as User;
}

describe('maintenance dashboard — technician view scope (Req 7 + pick-up)', () => {
  const me = user({ id: 'u6', role: 'maintenance_worker', companyId: 'c3' });

  // A company (c3) inbox: some tickets mine, some a sibling technician's, an
  // unassigned company-routed ticket the tech can pick up (this is what the
  // new-task notification points at), one routed via the API assigneeCompanyId
  // field, an unassigned ticket for ANOTHER company, and a cleaning task.
  const inbox: Task[] = [
    task({ id: 't-mine-1', type: 'maintenance', assignedTo: 'u6', assignedCompany: 'c3' }),
    task({ id: 't-mine-2', type: 'maintenance', assignedTo: 'u6', assignedCompany: 'c3', priority: 'urgent' }),
    task({ id: 't-sibling', type: 'maintenance', assignedTo: 'u66', assignedCompany: 'c3' }),
    task({ id: 't-pickup-legacy', type: 'maintenance', assignedTo: undefined, assignedCompany: 'c3' }),
    task({ id: 't-pickup-api', type: 'maintenance', assignedTo: undefined, assigneeCompanyId: 'c3' }),
    task({ id: 't-other-company', type: 'maintenance', assignedTo: undefined, assigneeCompanyId: 'c2' }),
    task({ id: 't-cleaning', type: 'cleaning', assignedTo: 'u6' }),
  ];

  it('shows my assigned tickets AND unassigned company tickets (pick-up)', () => {
    const ids = visibleTickets(inbox, me).map((t) => t.id);
    expect(ids).toEqual(['t-mine-1', 't-mine-2', 't-pickup-legacy', 't-pickup-api']);
  });

  it('shows an unassigned company-routed ticket so the notification target is visible', () => {
    // Regression: previously hidden by the strict assignedTo filter, causing a
    // notification/dashboard mismatch. Now visible for pick-up.
    const ids = visibleTickets(inbox, me).map((t) => t.id);
    expect(ids).toContain('t-pickup-legacy');
    expect(ids).toContain('t-pickup-api'); // API assigneeCompanyId field too
  });

  it("still hides a sibling technician's ASSIGNED ticket in the same company", () => {
    const ids = visibleTickets(inbox, me).map((t) => t.id);
    expect(ids).not.toContain('t-sibling');
  });

  it('does not leak an unassigned ticket routed to ANOTHER company', () => {
    const ids = visibleTickets(inbox, me).map((t) => t.id);
    expect(ids).not.toContain('t-other-company');
  });

  it('never leaks cleaning tickets into the maintenance dashboard', () => {
    const ids = visibleTickets(inbox, me).map((t) => t.id);
    expect(ids).not.toContain('t-cleaning');
  });

  it('respects the priority filter on top of the visibility scope', () => {
    const ids = visibleTickets(inbox, me, 'urgent').map((t) => t.id);
    expect(ids).toEqual(['t-mine-2']);
  });

  it('does NOT restrict managers — supervisor sees all company maintenance tickets', () => {
    const supervisor = user({ id: 'u5', role: 'maintenance_supervisor', companyId: 'c3' });
    const ids = visibleTickets(inbox, supervisor).map((t) => t.id);
    expect(ids).toEqual([
      't-mine-1', 't-mine-2', 't-sibling', 't-pickup-legacy', 't-pickup-api', 't-other-company',
    ]);
  });

  it('does NOT restrict admin', () => {
    const admin = user({ id: 'u1', role: 'admin', companyId: undefined });
    const ids = visibleTickets(inbox, admin).map((t) => t.id);
    expect(ids).toEqual([
      't-mine-1', 't-mine-2', 't-sibling', 't-pickup-legacy', 't-pickup-api', 't-other-company',
    ]);
  });
});
