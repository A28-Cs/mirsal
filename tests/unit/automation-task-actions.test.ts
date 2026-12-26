// VIORA — the two task-creating automation actions.
//
// Regression cover for a bug that made both of them a no-op in every
// deployment: TaskAudit.actorId is a hard foreign key to users.id, and the
// actions stamped the literal string 'system', which matches no user. Postgres
// rejected the nested create, the executor's own catch turned it into a plain
// `{ ok: false }` line, and the operator got a red automation-log entry with a
// Prisma error in it and no cleaning task — silently, on every checkout.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Booking } from '@/types';

const { taskCreate, userFindUnique } = vi.hoisted(() => ({
  taskCreate: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    task: { create: taskCreate },
    user: { findUnique: userFindUnique },
  },
}));
vi.mock('@/lib/payments/create', () => ({ createPaymentLinkForBooking: vi.fn() }));
vi.mock('@/lib/messages/send', () => ({ dispatchMessage: vi.fn() }));
vi.mock('@/lib/notifications/create', () => ({
  createNotification: vi.fn(),
  propertyScope: vi.fn(() => ({})),
  safeNotify: vi.fn(async (fn: () => unknown) => fn()),
}));

import { ACTION_MAP } from '@/lib/automation/actions';

const booking: Booking = {
  id: 'b1',
  unitId: 'u1',
  propertyId: 'p1',
  ownerId: 'own1',
  operatorId: 'op1',
  guestName: 'ضيف تجريبي',
  guestPhone: '0500000000',
  guestEmail: 'guest@example.com',
  source: 'manual',
  status: 'checked_out',
  checkIn: '2026-08-20',
  checkOut: '2026-08-22',
  totalAmount: 1000,
  commission: 150,
  createdAt: '2026-08-12',
};

const OPERATOR = { id: 'op1', name: 'مشغّل', role: 'operator' };

describe.each([
  ['create_cleaning_task', 'cleaning'] as const,
  ['create_maintenance_task', 'maintenance'] as const,
])('automation action: %s', (action, expectedType) => {
  beforeEach(() => {
    taskCreate.mockReset().mockResolvedValue({ id: 't1' });
    userFindUnique.mockReset().mockResolvedValue(OPERATOR);
  });

  it('stamps the audit row with a real user id, never the string "system"', async () => {
    const res = await ACTION_MAP[action].execute({ booking, params: {} });

    expect(res.ok).toBe(true);
    expect(userFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'op1' } }),
    );
    const data = taskCreate.mock.calls[0][0].data;
    expect(data.type).toBe(expectedType);
    expect(data.auditLog.create[0].actorId).toBe('op1');
    expect(data.auditLog.create[0].actorId).not.toBe('system');
  });

  it('scopes the task to the booking property’s operating company', async () => {
    await ACTION_MAP[action].execute({ booking, params: {}, companyId: 'co1' });
    expect(taskCreate.mock.calls[0][0].data.companyId).toBe('co1');
  });

  it('still creates the task when no actor row exists, just without an audit row', async () => {
    userFindUnique.mockResolvedValue(null);

    const res = await ACTION_MAP[action].execute({ booking, params: {} });

    expect(res.ok).toBe(true);
    expect(taskCreate).toHaveBeenCalledTimes(1);
    expect(taskCreate.mock.calls[0][0].data.auditLog).toBeUndefined();
  });

  it('renders placeholders in the task title', async () => {
    await ACTION_MAP[action].execute({
      booking,
      params: { title: 'مهمة وحدة {{unitNumber}} — {{guestName}}' },
      unitNumber: '901',
    });
    expect(taskCreate.mock.calls[0][0].data.title).toBe('مهمة وحدة 901 — ضيف تجريبي');
  });
});
