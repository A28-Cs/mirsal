// VIORA — post-cancellation logistics.
//
// REGRESSION: the cleaning task created after a channel cancellation stamped
// its audit row with `actorId: 'system'`. TaskAudit.actorId is a hard foreign
// key to users.id and no such user exists, so EVERY create violated the
// constraint and was swallowed by a bare `.catch(() => null)`. The unit was
// flagged "Needs Cleaning" and no crew was ever dispatched — silently.
//
// Only an end-to-end run surfaced it; unit tests over the pure helpers could
// not, because the failure lived in the database round trip.

import { describe, it, expect, vi } from 'vitest';
import {
  runCancellationLogistics,
  cancellationCleaningDescription,
} from '@/lib/channels/logistics';

type Captured = Record<string, unknown>;

/** Minimal Prisma double that records what the task create was handed. */
function makeDb(opts: { user?: { id: string; name: string; role: string } | null } = {}) {
  const captured: { task?: Captured } = {};
  const db = {
    booking: { count: vi.fn().mockResolvedValue(0) },
    unit: { update: vi.fn().mockResolvedValue({}) },
    property: { findUnique: vi.fn().mockResolvedValue({ companyId: 'co1' }) },
    user: { findUnique: vi.fn().mockResolvedValue(opts.user ?? null) },
    task: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }: { data: Captured }) => {
        captured.task = data;
        return { id: 'task-created' };
      }),
    },
  };
  return { db, captured };
}

const input = {
  bookingId: 'b1', unitId: 'u1', propertyId: 'p1',
  guestName: 'ضيف', checkOut: '2032-03-14',
  createdBy: 'user-7', reason: 'removed_from_feed',
};

describe('cleaning task dispatch', () => {
  it('never stamps a non-existent user as the audit actor', async () => {
    const { db, captured } = makeDb({
      user: { id: 'user-7', name: 'سالم', role: 'operator' },
    });
    const r = await runCancellationLogistics(db as never, input);

    expect(r.cleaningTaskId).toBe('task-created');
    const audit = (captured.task!.auditLog as { create: Captured[] }).create[0];
    expect(audit.actorId).toBe('user-7');
    expect(audit.actorId).not.toBe('system'); // the exact bug
    expect(audit.actorRole).toBe('operator'); // real role, not a guess
  });

  it('still creates the task when no valid actor can be resolved', async () => {
    // Losing the audit line is survivable; losing the cleaning task is not.
    const { db, captured } = makeDb({ user: null });
    const r = await runCancellationLogistics(db as never, input);

    expect(r.cleaningTaskId).toBe('task-created');
    expect(captured.task!.auditLog).toBeUndefined();
    expect(db.task.create).toHaveBeenCalledOnce();
  });

  it('looks the actor up rather than trusting the caller-supplied id', async () => {
    const { db } = makeDb({ user: { id: 'user-7', name: 'س', role: 'operator' } });
    await runCancellationLogistics(db as never, input);
    expect(db.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-7' } }),
    );
  });

  it('skips the lookup entirely when no creator was passed', async () => {
    const { db, captured } = makeDb();
    const r = await runCancellationLogistics(db as never, { ...input, createdBy: null });
    expect(db.user.findUnique).not.toHaveBeenCalled();
    expect(r.cleaningTaskId).toBe('task-created');
    expect(captured.task!.auditLog).toBeUndefined();
  });

  it('reports a genuine create failure instead of swallowing it', async () => {
    const { db } = makeDb({ user: { id: 'user-7', name: 'س', role: 'operator' } });
    db.task.create = vi.fn().mockRejectedValue(new Error('FK violated'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const r = await runCancellationLogistics(db as never, input);

    expect(r.cleaningTaskId).toBeUndefined(); // never throws
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('cleaning task NOT created'));
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('b1'));
    spy.mockRestore();
  });

  it('is idempotent when a cleaning task already exists', async () => {
    const { db } = makeDb({ user: { id: 'user-7', name: 'س', role: 'operator' } });
    db.task.findFirst = vi.fn().mockResolvedValue({ id: 'existing' });
    const r = await runCancellationLogistics(db as never, input);
    expect(r.cleaningTaskExisted).toBe(true);
    expect(db.task.create).not.toHaveBeenCalled();
  });

  it('does not steal a unit that another stay currently occupies', async () => {
    const { db } = makeDb({ user: { id: 'user-7', name: 'س', role: 'operator' } });
    db.booking.count = vi.fn().mockResolvedValue(1); // someone is checked in
    const r = await runCancellationLogistics(db as never, input);
    expect(r.unitFlaggedForCleaning).toBe(false);
    expect(db.unit.update).not.toHaveBeenCalled();
  });

  it('gates the task on before/after photos in its description', () => {
    const d = cancellationCleaningDescription({ guestName: 'ضيف', reason: 'x' });
    expect(d).toContain('قبل');
    expect(d).toContain('بعد');
  });
});
