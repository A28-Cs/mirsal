// VIORA — maintenance fault types, single source of truth.
//
// Before the /maintenance page was merged into the Operational Task Workspace
// (/tasks), this table was copy-pasted in FOUR places — the maintenance
// dashboard, CompleteTaskDialog, the report-a-fault modal on /tasks, and the
// per-unit maintenance log — each with its own label spelling and colours.
// Everything that renders or filters a `Task.faultType` now reads from here.

import { Zap, Droplets, Wind, HardHat, Monitor, MoreHorizontal } from 'lucide-react';
import type { MaintenanceFaultType } from '@/types';

export interface FaultTypeConfig {
  /** Arabic label — the dictionary key too (see lib/i18n: keys ARE the Arabic strings). */
  labelAr: string;
  labelEn: string;
  icon: React.ElementType;
  /** Icon tint for the chip/tile treatment. */
  tint: string;
  /** Text + background pair for the inline badge on a task row. */
  badge: string;
}

export const FAULT_TYPES: Record<MaintenanceFaultType, FaultTypeConfig> = {
  electrical: { labelAr: 'كهرباء', labelEn: 'Electrical', icon: Zap, tint: 'text-amber-500', badge: 'text-yellow-700 bg-yellow-100 dark:text-yellow-300 dark:bg-yellow-500/15' },
  plumbing: { labelAr: 'سباكة', labelEn: 'Plumbing', icon: Droplets, tint: 'text-sky-600', badge: 'text-blue-700 bg-blue-100 dark:text-blue-300 dark:bg-blue-500/15' },
  hvac: { labelAr: 'تكييف', labelEn: 'HVAC', icon: Wind, tint: 'text-cyan-600', badge: 'text-cyan-700 bg-cyan-100 dark:text-cyan-300 dark:bg-cyan-500/15' },
  structural: { labelAr: 'إنشائي', labelEn: 'Structural', icon: HardHat, tint: 'text-orange-600', badge: 'text-gray-700 bg-gray-100 dark:text-gray-300 dark:bg-gray-500/15' },
  appliance: { labelAr: 'أجهزة', labelEn: 'Appliance', icon: Monitor, tint: 'text-fuchsia-500', badge: 'text-purple-700 bg-purple-100 dark:text-purple-300 dark:bg-purple-500/15' },
  other: { labelAr: 'أخرى', labelEn: 'Other', icon: MoreHorizontal, tint: 'text-viora-gold', badge: 'text-gray-700 bg-gray-100 dark:text-gray-300 dark:bg-gray-500/15' },
};

/** Stable render order for pickers, filter options and tiles. */
export const FAULT_TYPE_KEYS: MaintenanceFaultType[] = [
  'electrical',
  'plumbing',
  'hvac',
  'structural',
  'appliance',
  'other',
];

/** Arabic label for a fault type (the `t()` dictionary key as well). */
export function faultLabel(key: MaintenanceFaultType): string {
  return FAULT_TYPES[key].labelAr;
}
