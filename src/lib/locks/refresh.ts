// VIORA — shared live status refresh for smart locks
//
// Pulls the current battery/online reading from the active lock provider and
// persists it. Shared by the single-lock GET and the list GET so the list
// view doesn't go stale — previously only the detail endpoint (`/api/locks/:id`)
// live-refreshed; the list endpoint just returned whatever battery% was last
// stored (usually the value seeded once at creation time), so the dashboard
// could show "100%" long after the real device had drained to e.g. 55% —
// the fix is to live-refresh on every list fetch too, same as the detail view.

import { prisma } from '@/lib/prisma';
import {
  createNotification,
  safeNotify,
  lockLowBatteryNotification,
  propertyScope,
} from '@/lib/notifications/create';
import type { LockProviderClient } from '@/lib/locks/types';
import type { SmartLock } from '@/types';

export interface RefreshableLock {
  id: string;
  name: string;
  externalId: string | null;
  status: SmartLock['status'];
}

/**
 * Refresh one lock's live battery/status from the provider and persist it.
 * Fires a one-time low-battery notification on the transition into
 * `low_battery` (same de-dupe behaviour the detail endpoint always had).
 */
export async function refreshLockLiveStatus<T extends RefreshableLock>(
  lock: T,
  provider: LockProviderClient,
) {
  const reading = await provider.readStatus(lock.externalId ?? undefined);
  const status: SmartLock['status'] = !reading.online
    ? 'offline'
    : reading.battery < 25
      ? 'low_battery'
      : 'online';

  const updated = await prisma.smartLock.update({
    where: { id: lock.id },
    data: { battery: reading.battery, status, lastSeenAt: new Date() },
    include: { accessCodes: { orderBy: { createdAt: 'desc' } } },
  });

  if (status === 'low_battery' && lock.status !== 'low_battery') {
    // A lock carries no company of its own — it is reached only via
    // unit -> property, the same path `smartLockWhere()` scopes reads by. The
    // lookup lives inside this branch on purpose: refresh runs for every lock
    // on every list fetch, whereas the low-battery transition fires once, so
    // joining the property into the update above would cost a join per lock
    // per page load to serve a rare alert.
    const unit = await prisma.unit
      .findUnique({
        where: { id: updated.unitId },
        select: { propertyId: true, property: { select: { companyId: true } } },
      })
      .catch(() => null);
    if (unit) {
      await safeNotify(() =>
        createNotification(
          lockLowBatteryNotification({
            lockName: updated.name,
            battery: updated.battery,
            scope: propertyScope(unit.propertyId, unit.property.companyId),
          }),
        ),
      );
    }
  }

  return updated;
}
