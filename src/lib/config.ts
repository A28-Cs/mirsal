import { UnitStatus, TaskStatus, TaskType, BuiltinTaskType, TaskCategory, BookingSource, UserRole, TaskPriority } from '@/types';
import { ShieldCheck, Building2, ClipboardCheck, Sparkles, HardHat, Wrench, Crown, CirclePlus, UserCheck, Timer, CheckCircle2, BadgeCheck, type LucideIcon } from 'lucide-react';
export { adminRoleConfig } from '@/lib/admin-roles';

// A single unified chip color (brand beige) across every unit/task status —
// same treatment as ROLE_BADGE_COLOR below: statuses are told apart by their
// label now, not by a rainbow of chip colors.
const STATUS_BADGE_BG = 'bg-[#f3e7d7]';
const STATUS_BADGE_TEXT = 'text-[#8a6a3f]';

export const unitStatusConfig: Record<UnitStatus, { label: string; labelAr: string; color: string; bg: string }> = {
  available: { label: 'Available', labelAr: 'متاحة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  occupied: { label: 'Occupied', labelAr: 'مشغولة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  reserved: { label: 'Reserved', labelAr: 'محجوزة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  cleaning: { label: 'Cleaning', labelAr: 'بانتظار التنظيف', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  maintenance: { label: 'Maintenance', labelAr: 'تحت الصيانة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
};

export const taskStatusConfig: Record<TaskStatus, { label: string; labelAr: string; color: string; bg: string }> = {
  new: { label: 'New', labelAr: 'جديدة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  assigned: { label: 'Assigned', labelAr: 'تم الإسناد', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  in_progress: { label: 'In Progress', labelAr: 'قيد التنفيذ', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  completed: { label: 'Completed', labelAr: 'مكتملة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
  approved: { label: 'Approved', labelAr: 'معتمدة', color: STATUS_BADGE_TEXT, bg: STATUS_BADGE_BG },
};

/**
 * Per-status accent, additive ONLY for the tasks module's redesigned
 * StatusBadge (board/list/table/drawer) — every existing consumer of
 * `taskStatusConfig` above (dashboard, maintenance, property detail, unit
 * maintenance tab, OperationalCalendar, OperatorOverview, TaskDetailModal)
 * keeps reading the original label/labelAr/color/bg fields untouched, so the
 * deliberate "one shared badge color" decision documented above is
 * unaffected outside /tasks. `chip` follows the tint-background convention
 * used elsewhere in the app: a soft `/10`-`/12` background + full-strength
 * text, both keyed off the matching --status-* token in globals.css.
 */
export const taskStatusAccent: Record<TaskStatus, { icon: LucideIcon; chip: string }> = {
  new: { icon: CirclePlus, chip: 'border-status-new/25 bg-status-new/10 text-status-new' },
  assigned: { icon: UserCheck, chip: 'border-status-assigned/25 bg-status-assigned/10 text-status-assigned' },
  in_progress: { icon: Timer, chip: 'border-status-progress/25 bg-status-progress/10 text-status-progress' },
  completed: { icon: CheckCircle2, chip: 'border-status-completed/25 bg-status-completed/10 text-status-completed' },
  approved: { icon: BadgeCheck, chip: 'border-status-approved/25 bg-status-approved/10 text-status-approved' },
};

/**
 * Color coding for task categories on the Operational Calendar. Each entry
 * provides an accent color (event bar / dot), a soft background + text pair for
 * chips, a solid dot class, and an Arabic label. Cleaning = cyan, Maintenance
 * = orange, matching the icons used in the task detail modal.
 */
export interface TaskCategoryStyle {
  labelAr: string;
  label: string;
  dot: string;
  bg: string;
  text: string;
  border: string;
  event: string;
}

/** Styling for the three BUILT-IN task categories. */
export const taskTypeCalendarConfig: Record<BuiltinTaskType, TaskCategoryStyle> = {
  cleaning: {
    labelAr: 'تنظيف',
    label: 'Cleaning',
    dot: 'bg-cyan-500',
    bg: 'bg-cyan-50',
    text: 'text-cyan-700',
    border: 'border-cyan-200',
    event: 'bg-cyan-100 text-cyan-800',
  },
  maintenance: {
    labelAr: 'صيانة',
    label: 'Maintenance',
    dot: 'bg-orange-500',
    bg: 'bg-orange-50',
    text: 'text-orange-700',
    border: 'border-orange-200',
    event: 'bg-orange-100 text-orange-800',
  },
  general: {
    labelAr: 'مهمة عامة',
    label: 'General',
    dot: 'bg-slate-500',
    bg: 'bg-slate-50',
    text: 'text-slate-700',
    border: 'border-slate-200',
    event: 'bg-slate-100 text-slate-800',
  },
};

/**
 * Color palette used to render CUSTOM (admin-defined) categories. A custom
 * category stores just a color-family token (e.g. 'violet'); we expand it here
 * into the same style shape used by the built-ins. Unknown tokens fall back to
 * a neutral slate palette.
 */
export const TASK_CATEGORY_PALETTE: Record<string, Omit<TaskCategoryStyle, 'labelAr' | 'label'>> = {
  violet: { dot: 'bg-violet-500', bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200', event: 'bg-violet-100 text-violet-800' },
  emerald: { dot: 'bg-emerald-500', bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', event: 'bg-emerald-100 text-emerald-800' },
  rose: { dot: 'bg-rose-500', bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', event: 'bg-rose-100 text-rose-800' },
  amber: { dot: 'bg-amber-500', bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', event: 'bg-amber-100 text-amber-800' },
  blue: { dot: 'bg-blue-500', bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', event: 'bg-blue-100 text-blue-800' },
  teal: { dot: 'bg-teal-500', bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200', event: 'bg-teal-100 text-teal-800' },
  fuchsia: { dot: 'bg-fuchsia-500', bg: 'bg-fuchsia-50', text: 'text-fuchsia-700', border: 'border-fuchsia-200', event: 'bg-fuchsia-100 text-fuchsia-800' },
  slate: { dot: 'bg-slate-500', bg: 'bg-slate-50', text: 'text-slate-700', border: 'border-slate-200', event: 'bg-slate-100 text-slate-800' },
};

/** The color tokens offered when creating a custom category. */
export const TASK_CATEGORY_COLORS = Object.keys(TASK_CATEGORY_PALETTE);

/**
 * Resolve the display style for ANY task category key — built-in or custom.
 * Pass the runtime list of custom categories (from the store) so custom keys
 * resolve to their chosen label/color; unknown keys degrade gracefully.
 */
export function resolveTaskCategory(
  type: TaskType,
  customCategories: TaskCategory[] = [],
): TaskCategoryStyle {
  const builtin = taskTypeCalendarConfig[type as BuiltinTaskType];
  if (builtin) return builtin;
  const custom = customCategories.find((c) => c.key === type);
  if (custom) {
    const palette = TASK_CATEGORY_PALETTE[custom.color] ?? TASK_CATEGORY_PALETTE.slate;
    return { labelAr: custom.labelAr, label: custom.key, ...palette };
  }
  // Unknown key (e.g. a deleted custom category): neutral fallback using the key.
  return { labelAr: type, label: type, ...TASK_CATEGORY_PALETTE.slate };
}

/** Visual priority pills for the create-task form and board cards — colour
 *  carries meaning (red → gray) instead of relying on a plain `<select>` label.
 *  Shared between src/app/(dashboard)/tasks/new/page.tsx and TaskBoardCard so
 *  the create form and the board agree on exactly the same styling. */
// Dot colors reference the `.tasks-theme`-scoped `--priority-*` tokens
// (globals.css) — copied verbatim from design/Samples/Clean Sweep (1)'s
// `priorities` array (src/lib/cleaning-data.ts). The reference uses a single
// unified "active" pill style (`border-primary bg-primary/10 font-semibold`)
// rather than a distinct background per priority, so there is no separate
// `active`/`text` field here anymore — callers apply that shared class.
export const PRIORITY_OPTIONS: { key: TaskPriority; label: string; dot: string }[] = [
  { key: 'urgent', label: 'عاجلة',  dot: 'bg-priority-urgent' },
  { key: 'high',   label: 'عالية',  dot: 'bg-priority-high' },
  { key: 'medium', label: 'متوسطة', dot: 'bg-priority-medium' },
  { key: 'low',    label: 'منخفضة', dot: 'bg-priority-low' },
];

export const bookingSourceConfig: Record<BookingSource, { label: string; color: string }> = {
  airbnb: { label: 'Airbnb', color: 'bg-rose-100 text-rose-700' },
  booking_com: { label: 'Booking.com', color: 'bg-blue-100 text-blue-700' },
  agoda: { label: 'Agoda', color: 'bg-indigo-100 text-indigo-700' },
  expedia: { label: 'Expedia', color: 'bg-yellow-100 text-yellow-700' },
  almatar: { label: 'المطار', color: 'bg-green-100 text-green-700' },
  almosafer: { label: 'المسافر', color: 'bg-emerald-100 text-emerald-700' },
  vrbo: { label: 'Vrbo', color: 'bg-sky-100 text-sky-700' },
  other: { label: 'قناة أخرى', color: 'bg-slate-100 text-slate-700' },
  manual: { label: 'يدوي', color: 'bg-gray-100 text-gray-700' },
};

// A single unified badge color (brand beige) across every role — roles are
// told apart by their icon + label now, not by a rainbow of chip colors.
const ROLE_BADGE_COLOR = 'bg-[#f3e7d7] text-[#8a6a3f]';

export const roleConfig: Record<UserRole, { label: string; labelAr: string; color: string; icon: LucideIcon }> = {
  admin: { label: 'Admin', labelAr: 'الإدارة الرئيسية', color: ROLE_BADGE_COLOR, icon: ShieldCheck },
  operator: { label: 'Operator', labelAr: 'شركة التشغيل', color: ROLE_BADGE_COLOR, icon: Building2 },
  cleaning_supervisor: { label: 'Cleaning Supervisor', labelAr: 'مشرف النظافة', color: ROLE_BADGE_COLOR, icon: ClipboardCheck },
  cleaning_worker: { label: 'Cleaning Worker', labelAr: 'عامل النظافة', color: ROLE_BADGE_COLOR, icon: Sparkles },
  maintenance_supervisor: { label: 'Maintenance Supervisor', labelAr: 'مشرف الصيانة', color: ROLE_BADGE_COLOR, icon: HardHat },
  maintenance_worker: { label: 'Maintenance Worker', labelAr: 'فني الصيانة', color: ROLE_BADGE_COLOR, icon: Wrench },
  owner: { label: 'Owner', labelAr: 'المالك/المستثمر', color: ROLE_BADGE_COLOR, icon: Crown },
};
