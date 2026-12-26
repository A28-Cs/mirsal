// VIORA — Channex ARI sync engine (outbox/queue, rate-limited, retrying)
//
// This is the real integration layer behind the "manual publish" flow in
// channel-manager/publish/route.ts: it pushes live availability + rate data to
// Channex automatically whenever a booking or a unit's price changes, using an
// outbox pattern rather than a polling loop.
//
//   enqueueAvailabilitySync(unitId) / enqueueRateSync(unitId)
//     Called from the real domain-event call sites (booking create/update/
//     cancel, unit price edit). Drops a lightweight "this unit is dirty"
//     marker — no payload, so nothing can go stale between enqueue and drain.
//     Multiple changes to the same unit before the next drain collapse onto
//     one pending row.
//
//   drainQueue()
//     Meant to be hit on a short interval (recommended ~10s) by an external
//     scheduler, same shape as automations/cron. Recomputes each dirty unit's
//     CURRENT state fresh from the DB and batches everything due into at most
//     ONE POST /availability and ONE POST /restrictions call — this is what
//     keeps VIORA under Channex's 10-requests/minute-per-property ceiling
//     (each 10s tick is at most 1 call per kind = 6/min) instead of firing one
//     call per changed unit. Failures (429/5xx) reschedule with backoff
//     instead of retrying inline.
//
//   fullSync()
//     Channex PMS-certification "Test Case #1: Full Sync" — 500 days of
//     availability for every mapped unit in ONE call, and 500 days of
//     rates/restrictions for every mapped unit in ONE call. Auto-provisions
//     (room type + rate plan) any unit that isn't mapped to Channex yet.

import { prisma } from '@/lib/prisma';
import { resolveChannexConfig } from '@/lib/settings/app-settings';
import { ChannexChannelManagerProvider } from './providers/channex';
import { toDay, msToDateStr, DAY_MS, todayMs, BLOCKING_STATUSES } from '@/lib/availability';

const FULL_SYNC_DAYS = 500;
// Keeps a single drain tick's payload small and the "how much can go wrong at
// once" blast radius bounded, independent of the property's total unit count.
const MAX_UNITS_PER_DRAIN = 200;
// VIORA is SAR-wide today (Payment/Transfer/etc. all default to SAR) — there's
// no per-property currency setting to read yet.
const DEFAULT_CURRENCY = 'SAR';

export interface AvailabilitySegment {
  dateFrom: string;
  dateTo: string;
  availability: 0 | 1;
}

/**
 * Build a Channex client bound to one property, or null when the integration
 * is not fully configured. Exported so the channel-connection pipeline
 * (channex-channels.ts) resolves credentials exactly the same way the ARI sync
 * does, instead of re-reading settings on its own.
 */
export async function getChannexContext(channexPropertyId?: string): Promise<
  { provider: ChannexChannelManagerProvider; propertyId: string } | null
> {
  const cfg = await resolveChannexConfig();
  if (!cfg.enabled || !cfg.complete || !cfg.baseUrl || !cfg.apiKey) return null;
  // Prefer the explicitly supplied per-property ID; fall back to the global env setting.
  const resolvedPropertyId = channexPropertyId ?? cfg.propertyId;
  if (!resolvedPropertyId) return null;
  return {
    provider: new ChannexChannelManagerProvider({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      propertyId: resolvedPropertyId,
    }),
    propertyId: resolvedPropertyId,
  };
}

/**
 * Real per-date availability for a unit over the next `days`, derived live
 * from Booking rows (never a stored/cached value) and run-length-encoded into
 * contiguous free/busy ranges rather than one object per day.
 */
export async function computeAvailabilitySegments(
  unitId: string,
  days = FULL_SYNC_DAYS,
  window?: SyncDateRange,
): Promise<AvailabilitySegment[]> {
  // Clamp to the affected window when one is given (delta update); otherwise
  // cover the full horizon (full sync / recovery). `to` is inclusive, and a
  // window entirely in the past clamps to empty.
  const horizonStart = todayMs();
  const horizonEnd = horizonStart + days * DAY_MS;
  const start = window ? Math.max(horizonStart, toDay(window.from)) : horizonStart;
  const end = window ? Math.min(horizonEnd, toDay(window.to) + DAY_MS) : horizonEnd;
  if (start >= end) return [];

  const bookings = await prisma.booking.findMany({
    where: {
      unitId,
      status: { in: BLOCKING_STATUSES },
      checkIn: { lt: new Date(end) },
      checkOut: { gt: new Date(start) },
    },
    select: { checkIn: true, checkOut: true },
  });

  const busy = bookings
    .map((b): [number, number] => [
      Math.max(toDay(b.checkIn.toISOString()), start),
      Math.min(toDay(b.checkOut.toISOString()), end),
    ])
    .filter(([s, e]) => s < e)
    .sort((a, b) => a[0] - b[0]);

  const merged: Array<[number, number]> = [];
  for (const [s, e] of busy) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }

  const seg = (s: number, e: number, availability: 0 | 1): AvailabilitySegment => ({
    dateFrom: msToDateStr(s),
    dateTo: msToDateStr(e - DAY_MS),
    availability,
  });

  const segments: AvailabilitySegment[] = [];
  let cursor = start;
  for (const [s, e] of merged) {
    if (cursor < s) segments.push(seg(cursor, s, 1));
    segments.push(seg(s, e, 0));
    cursor = e;
  }
  if (cursor < end) segments.push(seg(cursor, end, 1));
  return segments;
}

/** VIORA's `pricePerNight` is already SAR major units — Channex wants a decimal string. */
export function formatRate(pricePerNight: number): string {
  return pricePerNight.toFixed(2);
}

interface MappableUnit {
  id: string;
  unitNumber: string;
  bedrooms: number;
  /** VIORA's parent-property name — unit numbers repeat across properties
   *  ("101" exists in every building), but Channex requires a room type
   *  title unique within the property, so it must be part of the title. */
  propertyName: string;
}

/** Read or create+persist a unit's Channex room type + rate plan. */
export async function ensureUnitMapping(
  unit: MappableUnit,
  provider: ChannexChannelManagerProvider,
  propertyId: string,
): Promise<{ roomTypeId: string; ratePlanId: string } | null> {
  const existing = await prisma.channexRoomMapping.findUnique({ where: { unitId: unit.id } });
  if (existing && existing.channexPropertyId === propertyId) {
    return { roomTypeId: existing.channexRoomTypeId, ratePlanId: existing.channexRatePlanId };
  }

  const result = await provider.provisionUnit({
    title: `${unit.propertyName} - ${unit.unitNumber}`,
    occAdults: Math.max(2, unit.bedrooms * 2),
    currency: DEFAULT_CURRENCY,
  });
  if (!result.ok) return null;

  const mapping = await prisma.channexRoomMapping.upsert({
    where: { unitId: unit.id },
    create: {
      unitId: unit.id,
      channexPropertyId: propertyId,
      channexRoomTypeId: result.roomTypeId,
      channexRatePlanId: result.ratePlanId,
    },
    update: {
      channexPropertyId: propertyId,
      channexRoomTypeId: result.roomTypeId,
      channexRatePlanId: result.ratePlanId,
    },
  });
  return { roomTypeId: mapping.channexRoomTypeId, ratePlanId: mapping.channexRatePlanId };
}

function toMappable(unit: {
  id: string;
  unitNumber: string;
  bedrooms: number;
  property: { name: string; nameAr: string };
}): MappableUnit {
  return { ...unit, propertyName: unit.property.nameAr || unit.property.name };
}

// ---------------------------------------------------------------------------
// Outbox — enqueue
// ---------------------------------------------------------------------------

export interface SyncDateRange {
  /** YYYY-MM-DD inclusive. */
  from: string;
  /** YYYY-MM-DD inclusive. */
  to: string;
}

async function enqueue(
  unitId: string,
  kind: 'availability' | 'rate',
  range?: SyncDateRange,
): Promise<void> {
  const existing = await prisma.channexSyncTask.findFirst({
    where: { unitId, kind, status: 'pending' },
    select: { id: true, dateFrom: true, dateTo: true },
  });
  if (!existing) {
    await prisma.channexSyncTask.create({
      data: { unitId, kind, dateFrom: range?.from ?? null, dateTo: range?.to ?? null },
    });
    return;
  }
  // Already queued: widen the pending task's window to cover this change too.
  // A null window means "full horizon" and always wins.
  if (existing.dateFrom === null || existing.dateTo === null) return;
  if (!range) {
    await prisma.channexSyncTask.update({
      where: { id: existing.id },
      data: { dateFrom: null, dateTo: null },
    });
    return;
  }
  const from = range.from < existing.dateFrom ? range.from : existing.dateFrom;
  const to = range.to > existing.dateTo ? range.to : existing.dateTo;
  if (from === existing.dateFrom && to === existing.dateTo) return;
  await prisma.channexSyncTask.update({
    where: { id: existing.id },
    data: { dateFrom: from, dateTo: to },
  });
}

export const enqueueAvailabilitySync = (unitId: string, range?: SyncDateRange) =>
  enqueue(unitId, 'availability', range);
export const enqueueRateSync = (unitId: string, range?: SyncDateRange) =>
  enqueue(unitId, 'rate', range);

// ---------------------------------------------------------------------------
// Outbox — drain
// ---------------------------------------------------------------------------

// 429 -> Channex's own guidance: pause ~1 minute. 5xx -> exponential backoff.
function backoffFor(code: string | undefined, attempts: number): number {
  if (code === 'rate_limited') return 60_000;
  const steps = [30_000, 60_000, 120_000, 300_000, 600_000];
  return steps[Math.min(attempts, steps.length - 1)];
}

interface DrainSummary {
  configured: boolean;
  availability: { batched: number; ok: boolean; taskId?: string; error?: string };
  rate: { batched: number; ok: boolean; taskId?: string; error?: string };
}

export async function drainQueue(): Promise<DrainSummary> {
  const ctx = await getChannexContext();
  if (!ctx) {
    return {
      configured: false,
      availability: { batched: 0, ok: true },
      rate: { batched: 0, ok: true },
    };
  }
  const { provider, propertyId } = ctx;
  const now = new Date();

  const [availabilityResult, rateResult] = await Promise.all([
    drainKind('availability', provider, propertyId, now),
    drainKind('rate', provider, propertyId, now),
  ]);

  return { configured: true, availability: availabilityResult, rate: rateResult };
}

async function drainKind(
  kind: 'availability' | 'rate',
  defaultProvider: ChannexChannelManagerProvider,
  defaultPropertyId: string,
  now: Date,
): Promise<{ batched: number; ok: boolean; taskId?: string; error?: string }> {
  const due = await prisma.channexSyncTask.findMany({
    where: { kind, status: 'pending', nextAttemptAt: { lte: now } },
    take: MAX_UNITS_PER_DRAIN,
    orderBy: { createdAt: 'asc' },
    include: {
      unit: {
        select: {
          id: true,
          unitNumber: true,
          bedrooms: true,
          pricePerNight: true,
          property: { select: { name: true, nameAr: true, channexPropertyId: true } },
        },
      },
    },
  });
  if (due.length === 0) return { batched: 0, ok: true };

  await prisma.channexSyncTask.updateMany({
    where: { id: { in: due.map((t) => t.id) } },
    data: { status: 'processing' },
  });

  // Tasks whose unit failed to provision never make it into the API call —
  // they get rescheduled regardless of how the batch call itself goes.
  const unmappedTasks: typeof due = [];
  const settled = new Set<string>();
  let allOk = true;
  let firstTaskId: string | undefined;
  let firstError: string | undefined;

  try {
    // A unit must sync to ITS property's Channex property (stored by the
    // connect flow); the globally configured property is only the fallback
    // for legacy single-property setups. Pushing everything to the global
    // property re-provisions connected units onto the wrong Channex property
    // and their mappings ping-pong between the two, so group per property.
    const groups = new Map<string, typeof due>();
    for (const task of due) {
      const pid = task.unit.property.channexPropertyId ?? defaultPropertyId;
      const group = groups.get(pid);
      if (group) group.push(task);
      else groups.set(pid, [task]);
    }

    for (const [pid, tasks] of groups) {
      const provider =
        pid === defaultPropertyId ? defaultProvider : (await getChannexContext(pid))?.provider;
      if (!provider) {
        unmappedTasks.push(...tasks);
        continue;
      }

      const groupMapped: typeof due = [];
      let res: { ok: boolean; taskId?: string; error?: string; code?: string };

      if (kind === 'availability') {
        const values: Array<
          { room_type_id: string; availability: number } & (
            | { date: string }
            | { date_from: string; date_to: string }
          )
        > = [];
        for (const task of tasks) {
          const mapping = await ensureUnitMapping(toMappable(task.unit), provider, pid);
          if (!mapping) {
            unmappedTasks.push(task);
            continue;
          }
          groupMapped.push(task);
          // Delta update: push only the task's affected window. A task with no
          // window (price change, recovery) still covers the full horizon.
          const window =
            task.dateFrom && task.dateTo ? { from: task.dateFrom, to: task.dateTo } : undefined;
          const segments = await computeAvailabilitySegments(task.unit.id, FULL_SYNC_DAYS, window);
          for (const s of segments) {
            values.push(
              s.dateFrom === s.dateTo
                ? { room_type_id: mapping.roomTypeId, date: s.dateFrom, availability: s.availability }
                : {
                    room_type_id: mapping.roomTypeId,
                    date_from: s.dateFrom,
                    date_to: s.dateTo,
                    availability: s.availability,
                  },
            );
          }
        }
        res = values.length > 0 ? await provider.pushAvailability(values) : { ok: true };
      } else {
        const values: Array<
          { rate_plan_id: string; rate?: string } & ({ date: string } | { date_from: string; date_to: string })
        > = [];
        for (const task of tasks) {
          const mapping = await ensureUnitMapping(toMappable(task.unit), provider, pid);
          if (!mapping) {
            unmappedTasks.push(task);
            continue;
          }
          groupMapped.push(task);
          const start = todayMs();
          const end = start + FULL_SYNC_DAYS * DAY_MS;
          values.push({
            rate_plan_id: mapping.ratePlanId,
            date_from: msToDateStr(start),
            date_to: msToDateStr(end - DAY_MS),
            rate: formatRate(task.unit.pricePerNight),
          });
        }
        res = values.length > 0 ? await provider.pushRestrictions(values) : { ok: true };
      }

      await settleTasks(groupMapped, [], res);
      groupMapped.forEach((t) => settled.add(t.id));
      if (res.ok) {
        firstTaskId ??= res.taskId;
      } else {
        allOk = false;
        firstError ??= res.error;
      }
    }

    await settleTasks([], unmappedTasks, { ok: false, error: 'provisioning_failed' });
    unmappedTasks.forEach((t) => settled.add(t.id));
    return {
      batched: due.length,
      ok: allOk,
      ...(allOk ? { taskId: firstTaskId } : { error: firstError }),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'sync_failed';
    // Whatever wasn't settled yet (call threw mid-loop) gets rescheduled.
    const rest = due.filter((t) => !settled.has(t.id));
    await settleTasks([], rest, { ok: false, error: message });
    return { batched: due.length, ok: false, error: message };
  }
}

type QueueTask = { id: string; attempts: number };

/** Mark successfully-pushed tasks done; reschedule everything else with backoff. */
async function settleTasks(
  sentOk: QueueTask[],
  failed: QueueTask[],
  res: { ok: boolean; taskId?: string; error?: string; code?: string },
): Promise<void> {
  if (res.ok && sentOk.length > 0) {
    await prisma.channexSyncTask.updateMany({
      where: { id: { in: sentOk.map((t) => t.id) } },
      data: { status: 'done', channexTaskId: res.taskId ?? null, error: null },
    });
  }
  const toReschedule = res.ok ? failed : [...sentOk, ...failed];
  await Promise.all(
    toReschedule.map((t) =>
      prisma.channexSyncTask.update({
        where: { id: t.id },
        data: {
          status: 'pending',
          attempts: { increment: 1 },
          nextAttemptAt: new Date(Date.now() + backoffFor(res.code, t.attempts)),
          error: res.error ?? 'provisioning_failed',
        },
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Full sync — Channex certification Test Case #1
// ---------------------------------------------------------------------------

export interface FullSyncResult {
  ok: boolean;
  error?: string;
  unitCount: number;
  /** Units that failed to provision (e.g. a title collision) and were left
   *  out of the batch entirely — `ok:true` does NOT mean every unit synced. */
  unmappedUnitIds?: string[];
  availability?: { ok: boolean; taskId?: string; error?: string };
  restrictions?: { ok: boolean; taskId?: string; error?: string };
}

/**
 * 500 days of availability for ALL units in ONE call, and 500 days of
 * rates/restrictions for ALL units in ONE call — exactly Channex's certified
 * "Full Sync" shape. Auto-provisions any unit not yet mapped to Channex.
 *
 * @param vioraPropertyId - When supplied, syncs only the units belonging to
 *   this VIORA property, using its own `channexPropertyId`. When omitted, falls
 *   back to the global `CHANNEX_PROPERTY_ID` env setting and syncs all units.
 */
export async function fullSync(vioraPropertyId?: string): Promise<FullSyncResult> {
  // Resolve the Channex property ID: per-property from DB or global from env.
  let channexPropertyId: string | undefined;
  let unitFilter: { propertyId: string } | undefined;

  if (vioraPropertyId) {
    const prop = await prisma.property.findUnique({
      where: { id: vioraPropertyId },
      select: { channexPropertyId: true },
    });
    if (!prop?.channexPropertyId) {
      return { ok: false, error: 'property_not_connected_to_channex', unitCount: 0 };
    }
    channexPropertyId = prop.channexPropertyId;
    unitFilter = { propertyId: vioraPropertyId };
  }

  const ctx = await getChannexContext(channexPropertyId);
  if (!ctx) return { ok: false, error: 'channex_not_configured', unitCount: 0 };
  const { provider, propertyId } = ctx;

  const units = await prisma.unit.findMany({
    where: unitFilter,
    select: {
      id: true,
      unitNumber: true,
      bedrooms: true,
      pricePerNight: true,
      property: { select: { name: true, nameAr: true } },
    },
  });
  if (units.length === 0) return { ok: false, error: 'no_units', unitCount: 0 };

  const availabilityValues: Array<
    { room_type_id: string; date_from: string; date_to: string; availability: number }
  > = [];
  const restrictionValues: Array<
    { rate_plan_id: string; date_from: string; date_to: string; rate: string }
  > = [];
  const unmappedUnitIds: string[] = [];

  for (const unit of units) {
    const mapping = await ensureUnitMapping(toMappable(unit), provider, propertyId);
    if (!mapping) {
      unmappedUnitIds.push(unit.id);
      continue;
    }

    const segments = await computeAvailabilitySegments(unit.id, FULL_SYNC_DAYS);
    for (const s of segments) {
      availabilityValues.push({
        room_type_id: mapping.roomTypeId,
        date_from: s.dateFrom,
        date_to: s.dateTo,
        availability: s.availability,
      });
    }

    const start = todayMs();
    const end = start + FULL_SYNC_DAYS * DAY_MS;
    restrictionValues.push({
      rate_plan_id: mapping.ratePlanId,
      date_from: msToDateStr(start),
      date_to: msToDateStr(end - DAY_MS),
      rate: formatRate(unit.pricePerNight),
    });
  }

  const [availability, restrictions] = await Promise.all([
    provider.pushAvailability(availabilityValues),
    provider.pushRestrictions(restrictionValues),
  ]);

  return {
    ok: availability.ok && restrictions.ok && unmappedUnitIds.length === 0,
    unitCount: units.length,
    unmappedUnitIds: unmappedUnitIds.length > 0 ? unmappedUnitIds : undefined,
    availability,
    restrictions,
  };
}
