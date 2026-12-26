// Derived-data layer for the Smart Lock Management Dashboard (/locks
// redesign). Pure, framework-free functions only — no React, no store
// access — mirroring src/lib/tasks/derive.ts's pipeline shape: the page
// hands raw store slices here to be decorated, filtered, sorted, and
// summarized, so the KPI cards and the rendered grid always agree with the
// same numbers.

import { SmartLock, AccessCode, AccessLog, Unit, Property } from '@/types';
import { unitCode, providerLabel } from './display';

/** Battery percentage below which a lock is flagged "low battery" in the UI.
 *  Duplicated (deliberately, per the redesign plan) from the same threshold
 *  in lib/locks/refresh.ts and api/locks/route.ts — those two govern the
 *  server-computed `status: 'low_battery'`; this one only affects how the
 *  dashboard *displays* a lock whose battery has dipped but whose stored
 *  status hasn't caught up yet (identical value, not the same constant, so
 *  changing display behavior here never touches server logic). */
export const LOW_BATTERY_THRESHOLD = 25;

export type LockKpiKey = 'total' | 'online' | 'offline' | 'activeCodes' | 'lowBattery' | 'attention';

/** 'all' plus one filter per KPI card / toolbar pill. 'hasCodes' mirrors the
 *  KPI card's meaning (at least one currently-active code), distinct from
 *  activeCodes' raw *count*. */
export type LockStatusFilter = 'all' | 'online' | 'offline' | 'low_battery' | 'not_linked' | 'has_codes' | 'attention';

export type LockSortKey = 'newest' | 'name' | 'battery';

export interface LockFilters {
  /** Already-lowercased search text (empty = no filter). */
  q: string;
  status: LockStatusFilter;
  /** 'all' | a property id. */
  propertyId: string;
}

export const DEFAULT_LOCK_FILTERS: LockFilters = {
  q: '',
  status: 'all',
  propertyId: 'all',
};

export interface DecoratedLock {
  lock: SmartLock;
  unit?: Unit;
  property?: Property;
  offline: boolean;
  lowBattery: boolean;
  /** True only when the provider is live and this lock has no vendor
   *  lockId — matches LockDetailModal's `missingExternalIdLive` check. */
  notLinked: boolean;
  needsAttention: boolean;
  activeCodeCount: number;
  /** Most recent access-log entry's `at` for this lock, if any. */
  lastEventAt?: string;
  /** Lowercased searchable blob: name + unit number + property name(s) +
   *  externalId + provider label. */
  haystack: string;
}

export function decorateLocks(
  locks: SmartLock[],
  units: Unit[],
  properties: Property[],
  accessCodes: AccessCode[],
  accessLogs: AccessLog[],
  lockProviderLive: boolean,
): DecoratedLock[] {
  return locks.map((lock) => {
    const unit = units.find((u) => u.id === lock.unitId);
    const property = unit ? properties.find((p) => p.id === unit.propertyId) : undefined;

    const offline = lock.status === 'offline';
    const lowBattery = lock.status === 'low_battery' || lock.battery < LOW_BATTERY_THRESHOLD;
    const notLinked = lockProviderLive && !lock.externalId;
    const needsAttention = offline || lowBattery || notLinked;

    const activeCodeCount = accessCodes.filter((c) => c.lockId === lock.id && c.status === 'active').length;

    const lastEventAt = accessLogs
      .filter((l) => l.lockId === lock.id)
      .reduce<string | undefined>((latest, entry) => (!latest || entry.at > latest ? entry.at : latest), undefined);

    const haystack = [
      lock.name,
      unitCode(lock, units),
      unit?.unitNumber,
      property?.nameAr,
      property?.name,
      lock.externalId,
      providerLabel[lock.provider],
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return {
      lock,
      unit,
      property,
      offline,
      lowBattery,
      notLinked,
      needsAttention,
      activeCodeCount,
      lastEventAt,
      haystack,
    };
  });
}

export function applyLockFilters(rows: DecoratedLock[], filters: LockFilters): DecoratedLock[] {
  const q = filters.q.trim().toLowerCase();
  return rows.filter((row) => {
    if (q && !row.haystack.includes(q)) return false;
    if (filters.propertyId !== 'all' && row.property?.id !== filters.propertyId) return false;
    switch (filters.status) {
      case 'online':
        return !row.offline;
      case 'offline':
        return row.offline;
      case 'low_battery':
        return row.lowBattery;
      case 'not_linked':
        return row.notLinked;
      case 'has_codes':
        return row.activeCodeCount > 0;
      case 'attention':
        return row.needsAttention;
      default:
        return true;
    }
  });
}

export function sortLocks(rows: DecoratedLock[], key: LockSortKey): DecoratedLock[] {
  const sorted = [...rows];
  switch (key) {
    case 'name':
      sorted.sort((a, b) => a.lock.name.localeCompare(b.lock.name, 'ar'));
      break;
    case 'battery':
      sorted.sort((a, b) => a.lock.battery - b.lock.battery);
      break;
    case 'newest':
    default:
      sorted.sort((a, b) => new Date(b.lock.createdAt).getTime() - new Date(a.lock.createdAt).getTime());
      break;
  }
  return sorted;
}

/** KPI counts are computed from rows already narrowed by search + property
 *  (but NOT by the status filter) — same convention as the tasks module's
 *  kpiCounts, so the cards always sum to what's currently listed above the
 *  status pill, and clicking a card is the only thing that narrows further. */
export function lockKpiCounts(rows: DecoratedLock[]): Record<LockKpiKey, number> {
  return {
    total: rows.length,
    online: rows.filter((r) => !r.offline).length,
    offline: rows.filter((r) => r.offline).length,
    activeCodes: rows.reduce((sum, r) => sum + r.activeCodeCount, 0),
    lowBattery: rows.filter((r) => r.lowBattery).length,
    attention: rows.filter((r) => r.needsAttention).length,
  };
}
