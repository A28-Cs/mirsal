import type { LockProvider, SmartLock, Unit } from '@/types';

/** Short unit code shown next to a lock row, e.g. "A-101". */
export function unitCode(lock: SmartLock, units: Unit[]): string {
  const unit = units.find((u) => u.id === lock.unitId);
  return unit?.unitNumber ?? lock.name;
}

/** Brand label for a lock's provider, e.g. "TTLock". */
export const providerLabel: Record<LockProvider, string> = {
  ttlock: 'TTLock',
  yale: 'Yale',
  nuki: 'Nuki',
  igloohome: 'igloohome',
  mock: 'محاكاة',
};
