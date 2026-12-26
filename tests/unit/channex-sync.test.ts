import { describe, it, expect, beforeEach, vi } from 'vitest';
import { todayMs, msToDateStr, DAY_MS } from '@/lib/availability';

// In-memory stand-ins for the Prisma models channex-sync.ts touches.
const bookings: Array<{ unitId: string; status: string; checkIn: Date; checkOut: Date }> = [];
const roomMappings = new Map<string, { channexPropertyId: string; channexRoomTypeId: string; channexRatePlanId: string }>();
const syncTasks: Array<{ id: string; unitId: string; kind: string; status: string }> = [];
let taskIdCounter = 0;

vi.mock('@/lib/prisma', () => ({
  prisma: {
    booking: {
      findMany: vi.fn(async ({ where }: any) => {
        return bookings.filter(
          (b) =>
            b.unitId === where.unitId &&
            where.status.in.includes(b.status) &&
            b.checkIn < where.checkIn.lt &&
            b.checkOut > where.checkOut.gt,
        );
      }),
    },
    channexRoomMapping: {
      findUnique: vi.fn(async ({ where }: any) => {
        const m = roomMappings.get(where.unitId);
        return m ? { unitId: where.unitId, ...m } : null;
      }),
      upsert: vi.fn(async ({ where, create }: any) => {
        roomMappings.set(where.unitId, {
          channexPropertyId: create.channexPropertyId,
          channexRoomTypeId: create.channexRoomTypeId,
          channexRatePlanId: create.channexRatePlanId,
        });
        return { unitId: where.unitId, ...roomMappings.get(where.unitId) };
      }),
    },
    channexSyncTask: {
      findFirst: vi.fn(async ({ where }: any) =>
        syncTasks.find((t) => t.unitId === where.unitId && t.kind === where.kind && t.status === where.status) ?? null,
      ),
      create: vi.fn(async ({ data }: any) => {
        const task = { id: `task-${++taskIdCounter}`, status: 'pending', dateFrom: null, dateTo: null, ...data };
        syncTasks.push(task);
        return task;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const task = syncTasks.find((t) => t.id === where.id);
        if (task) Object.assign(task, data);
        return task;
      }),
    },
  },
}));

import { computeAvailabilitySegments, formatRate, ensureUnitMapping, enqueueAvailabilitySync } from '@/lib/channel-manager/channex-sync';
import type { ChannexChannelManagerProvider } from '@/lib/channel-manager/providers/channex';

beforeEach(() => {
  bookings.length = 0;
  roomMappings.clear();
  syncTasks.length = 0;
  taskIdCounter = 0;
});

describe('computeAvailabilitySegments', () => {
  it('returns one fully-free segment when there are no bookings', async () => {
    const segments = await computeAvailabilitySegments('unit-1', 10);
    expect(segments).toHaveLength(1);
    expect(segments[0].availability).toBe(1);
    expect(segments[0].dateFrom).toBe(msToDateStr(todayMs()));
    expect(segments[0].dateTo).toBe(msToDateStr(todayMs() + 9 * DAY_MS));
  });

  it('carves out a busy range in the middle of the window', async () => {
    const start = todayMs();
    bookings.push({
      unitId: 'unit-1',
      status: 'confirmed',
      checkIn: new Date(start + 2 * DAY_MS),
      checkOut: new Date(start + 4 * DAY_MS),
    });
    const segments = await computeAvailabilitySegments('unit-1', 10);
    expect(segments.map((s) => s.availability)).toEqual([1, 0, 1]);
    expect(segments[1].dateFrom).toBe(msToDateStr(start + 2 * DAY_MS));
    // check-out is exclusive: the busy range covers nights [2,4), last busy day is day 3.
    expect(segments[1].dateTo).toBe(msToDateStr(start + 3 * DAY_MS));
  });

  it('merges two overlapping/adjacent bookings into one busy segment', async () => {
    const start = todayMs();
    bookings.push(
      { unitId: 'unit-1', status: 'confirmed', checkIn: new Date(start), checkOut: new Date(start + 2 * DAY_MS) },
      { unitId: 'unit-1', status: 'checked_in', checkIn: new Date(start + 2 * DAY_MS), checkOut: new Date(start + 5 * DAY_MS) },
    );
    const segments = await computeAvailabilitySegments('unit-1', 10);
    expect(segments[0].availability).toBe(0);
    expect(segments[0].dateFrom).toBe(msToDateStr(start));
    expect(segments[0].dateTo).toBe(msToDateStr(start + 4 * DAY_MS));
  });

  it('ignores cancelled bookings (not a blocking status)', async () => {
    const start = todayMs();
    bookings.push({
      unitId: 'unit-1',
      status: 'cancelled',
      checkIn: new Date(start),
      checkOut: new Date(start + 3 * DAY_MS),
    });
    const segments = await computeAvailabilitySegments('unit-1', 10);
    expect(segments).toHaveLength(1);
    expect(segments[0].availability).toBe(1);
  });
});

describe('formatRate', () => {
  it('formats a whole-number rate as a 2-decimal string', () => {
    expect(formatRate(250)).toBe('250.00');
  });
});

describe('ensureUnitMapping', () => {
  const fakeProvider = {
    provisionUnit: vi.fn(async () => ({ ok: true as const, roomTypeId: 'room-x', ratePlanId: 'rate-x' })),
  } as unknown as ChannexChannelManagerProvider;

  it('provisions and persists a mapping when none exists', async () => {
    const m = await ensureUnitMapping(
      { id: 'unit-1', unitNumber: 'A-101', bedrooms: 1, propertyName: 'Test Property' },
      fakeProvider,
      'prop-1',
    );
    expect(m).toEqual({ roomTypeId: 'room-x', ratePlanId: 'rate-x' });
    expect(roomMappings.get('unit-1')?.channexRoomTypeId).toBe('room-x');
  });

  it('reuses an existing mapping for the same property without re-provisioning', async () => {
    roomMappings.set('unit-2', { channexPropertyId: 'prop-1', channexRoomTypeId: 'room-y', channexRatePlanId: 'rate-y' });
    const calls = (fakeProvider.provisionUnit as ReturnType<typeof vi.fn>).mock.calls.length;
    const m = await ensureUnitMapping(
      { id: 'unit-2', unitNumber: 'A-102', bedrooms: 1, propertyName: 'Test Property' },
      fakeProvider,
      'prop-1',
    );
    expect(m).toEqual({ roomTypeId: 'room-y', ratePlanId: 'rate-y' });
    expect((fakeProvider.provisionUnit as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
  });
});

describe('enqueueAvailabilitySync', () => {
  it('creates a pending task', async () => {
    await enqueueAvailabilitySync('unit-1');
    expect(syncTasks).toHaveLength(1);
    expect(syncTasks[0]).toMatchObject({ unitId: 'unit-1', kind: 'availability', status: 'pending' });
  });

  it('dedupes: a second enqueue while one is still pending does not create another row', async () => {
    await enqueueAvailabilitySync('unit-1');
    await enqueueAvailabilitySync('unit-1');
    expect(syncTasks).toHaveLength(1);
  });

  it('stores the affected date window so the drain pushes a delta, not the full horizon', async () => {
    await enqueueAvailabilitySync('unit-1', { from: '2026-12-10', to: '2026-12-11' });
    expect(syncTasks[0]).toMatchObject({ dateFrom: '2026-12-10', dateTo: '2026-12-11' });
  });

  it('widens a pending task window to the union of both changes', async () => {
    await enqueueAvailabilitySync('unit-1', { from: '2026-12-10', to: '2026-12-11' });
    await enqueueAvailabilitySync('unit-1', { from: '2026-12-20', to: '2026-12-22' });
    expect(syncTasks).toHaveLength(1);
    expect(syncTasks[0]).toMatchObject({ dateFrom: '2026-12-10', dateTo: '2026-12-22' });
  });

  it('a rangeless enqueue escalates a windowed pending task to the full horizon', async () => {
    await enqueueAvailabilitySync('unit-1', { from: '2026-12-10', to: '2026-12-11' });
    await enqueueAvailabilitySync('unit-1');
    expect(syncTasks).toHaveLength(1);
    expect(syncTasks[0]).toMatchObject({ dateFrom: null, dateTo: null });
  });

  it('a full-horizon pending task is never narrowed by a later windowed enqueue', async () => {
    await enqueueAvailabilitySync('unit-1');
    await enqueueAvailabilitySync('unit-1', { from: '2026-12-10', to: '2026-12-11' });
    expect(syncTasks[0]).toMatchObject({ dateFrom: null, dateTo: null });
  });
});
