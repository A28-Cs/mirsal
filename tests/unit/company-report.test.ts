import { describe, it, expect } from 'vitest';
import {
  buildCompanyReport,
  isTaskDone,
  type CompanyReportInput,
} from '@/lib/reports/company-report';

function make(overrides: Partial<CompanyReportInput> = {}): CompanyReportInput {
  return {
    units: [
      { id: 'u1', status: 'occupied' },
      { id: 'u2', status: 'reserved' },
      { id: 'u3', status: 'available' },
      { id: 'u4', status: 'cleaning' },
    ],
    tasks: [
      { id: 't1', type: 'cleaning', status: 'completed', companyId: 'c1', assigneeCompanyId: 'c1' },
      { id: 't2', type: 'cleaning', status: 'new', companyId: 'c1', assigneeCompanyId: 'c1' },
      { id: 't3', type: 'maintenance', status: 'approved', companyId: 'c1', assigneeCompanyId: 'c1' },
      { id: 't4', type: 'maintenance', status: 'in_progress', companyId: 'c1', assigneeCompanyId: 'c1' },
    ],
    bookings: [
      { id: 'b1', status: 'confirmed' },
      { id: 'b2', status: 'checked_in' },
      { id: 'b3', status: 'checked_out' },
    ],
    ...overrides,
  };
}

describe('isTaskDone', () => {
  it('treats completed and approved as done', () => {
    expect(isTaskDone('completed')).toBe(true);
    expect(isTaskDone('approved')).toBe(true);
  });
  it('treats other statuses as not done', () => {
    expect(isTaskDone('new')).toBe(false);
    expect(isTaskDone('assigned')).toBe(false);
    expect(isTaskDone('in_progress')).toBe(false);
  });
});

describe('buildCompanyReport', () => {
  it('counts units and occupancy (occupied + reserved)', () => {
    const r = buildCompanyReport(make());
    expect(r.units.total).toBe(4);
    expect(r.units.byStatus.occupied).toBe(1);
    expect(r.units.byStatus.reserved).toBe(1);
    // 2 of 4 -> 50%
    expect(r.units.occupancyRate).toBe(50);
  });

  it('aggregates tasks by status, type and completion rate', () => {
    const r = buildCompanyReport(make());
    expect(r.tasks.total).toBe(4);
    expect(r.tasks.completed).toBe(2); // t1 completed + t3 approved
    expect(r.tasks.open).toBe(2);
    expect(r.tasks.completionRate).toBe(50);
    expect(r.tasks.byType.cleaning).toBe(2);
    expect(r.tasks.byType.maintenance).toBe(2);
    expect(r.tasks.byStatus.completed).toBe(1);
    expect(r.tasks.byStatus.approved).toBe(1);
  });

  it('breaks out maintenance-specific counts', () => {
    const r = buildCompanyReport(make());
    expect(r.maintenance.total).toBe(2);
    expect(r.maintenance.completed).toBe(1); // t3 approved
    expect(r.maintenance.open).toBe(1); // t4 in_progress
  });

  it('counts active bookings (confirmed + checked_in)', () => {
    const r = buildCompanyReport(make());
    expect(r.bookings.total).toBe(3);
    expect(r.bookings.active).toBe(2);
  });

  it('handles empty input without dividing by zero', () => {
    const r = buildCompanyReport({ units: [], tasks: [], bookings: [] });
    expect(r.units.occupancyRate).toBe(0);
    expect(r.tasks.completionRate).toBe(0);
    expect(r.tasks.total).toBe(0);
    expect(r.maintenance.open).toBe(0);
  });
});
