// VIORA — Smart locks collection API
//   GET  /api/locks            -> list all locks (with their access codes)
//   GET  /api/locks?unitId=...  -> lock for one unit
//   POST /api/locks            -> add a new smart lock and assign it to a unit
//
// Provider note: hardware access always goes through the DB-aware
// resolveLockProvider(). In dev the mock provider simulates everything;
// an admin-configured TTLock integration (Settings) makes it hit real hardware.

import { prisma } from '@/lib/prisma';
import { mapSmartLock } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { resolveLockProvider, resolveLockProviderLive } from '@/lib/locks/provider';
import { refreshLockLiveStatus } from '@/lib/locks/refresh';
import { getRequestScope, mergeWhere, relationPropertyWhere, smartLockWhere } from '@/lib/auth/scope';
import type { LockProvider, SmartLock } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_PROVIDERS: LockProvider[] = ['ttlock', 'yale', 'nuki', 'igloohome', 'mock'];

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const unitId = url.searchParams.get('unitId') ?? undefined;
    const rows = await prisma.smartLock.findMany({
      where: mergeWhere(unitId ? { unitId } : undefined, smartLockWhere(scope)),
      include: {
        accessCodes: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'asc' },
    });

    // Live-refresh every row from the provider, same as the single-lock GET —
    // otherwise this list only ever reflects whatever battery/status was last
    // written (e.g. the value seeded once at creation), so a device that has
    // since drained in the real world keeps showing its old reading here
    // indefinitely. One lock's read failing (offline gateway, bad externalId,
    // ...) must not blank out the rest of the list, so each is isolated and
    // falls back to its last-known stored row on error.
    const provider = await resolveLockProvider();
    const refreshed = await Promise.all(
      rows.map(async (lock) => {
        try {
          return await refreshLockLiveStatus(lock, provider);
        } catch (err) {
          console.warn(`[locks] live refresh failed for lock ${lock.id}:`, err);
          return lock;
        }
      }),
    );

    return ok(refreshed.map(mapSmartLock));
  });
}

/**
 * Create a smart lock and assign it to a unit (1:1 — one lock per unit).
 * When the effective lock provider is live (e.g. TTLock configured in
 * Settings), we probe the device's status to seed battery/online state;
 * otherwise the mock provider returns stable simulated values.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const body = await parseBody<Partial<SmartLock>>(req);
    if (!body) return fail('invalid_body');

    const name = body.name?.trim();
    const unitId = body.unitId?.trim();
    const provider: LockProvider = VALID_PROVIDERS.includes(body.provider as LockProvider)
      ? (body.provider as LockProvider)
      : 'ttlock';
    const externalId = body.externalId?.trim() || null;

    if (!name) return fail('missing_name');
    if (!unitId) return fail('missing_unit');

    // In live mode a lock with no vendor externalId can never provision a PIN
    // or unlock remotely (TtlockProvider.requireLockId throws immediately) —
    // it would just look "added" in the UI and then fail mysteriously the
    // first time someone tries to use it. Block that at creation instead.
    if (!externalId && (await resolveLockProviderLive())) {
      return fail('missing_external_id_live', 422);
    }

    // Ensure the unit exists AND is in scope — an operator may only attach a
    // lock to one of their own company's units.
    const unit = await prisma.unit.findFirst({
      where: mergeWhere({ id: unitId }, relationPropertyWhere(scope)),
    });
    if (!unit) return fail('unit_not_found', 404);

    // Enforce the 1:1 relationship (unitId is @unique).
    const existing = await prisma.smartLock.findUnique({ where: { unitId } });
    if (existing) return fail('unit_already_has_lock', 409);

    // Seed battery/status from the provider (mock = stable; TTLock = live read).
    let battery = 100;
    let status: SmartLock['status'] = 'online';
    try {
      const client = await resolveLockProvider();
      const reading = await client.readStatus(externalId ?? undefined);
      battery = reading.battery;
      status = !reading.online ? 'offline' : reading.battery < 25 ? 'low_battery' : 'online';
    } catch {
      // Non-fatal: keep defaults if the provider probe fails.
    }

    const created = await prisma.smartLock.create({
      data: {
        ...(body.id ? { id: body.id } : {}),
        name,
        provider,
        externalId,
        unitId,
        battery,
        status,
        lastSeenAt: new Date(),
      },
      include: { accessCodes: { orderBy: { createdAt: 'desc' } } },
    });

    return ok(mapSmartLock(created), { status: 201 });
  });
}
