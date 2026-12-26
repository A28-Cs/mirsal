import { TaskType } from '@/types';

/**
 * Ready-made "work items" offered as a tappable grid when creating a task —
 * mirrors the reference design's "الأعمال المطلوبة" section. Selecting an
 * item just creates a normal ChecklistItem (see WorkItemsPicker), so nothing
 * downstream (worker tick-off, quality gate before completion, API payload,
 * schema) changes — this is purely a faster way to seed `task.checklist`.
 *
 * Only the two built-in task types get a preset list; any custom category
 * (admin-defined) falls back to an empty list — the picker then shows just
 * the free-form "add a custom item" input, same as before.
 */
export const WORK_ITEM_PRESETS: Record<string, string[]> = {
  cleaning: [
    'كنس ومسح الأرضيات',
    'تنظيف وتعقيم الحمامات',
    'تنظيف المطبخ والأجهزة',
    'تغيير المفارش والمناشف',
    'إزالة الغبار والأسطح',
    'تنظيف الزجاج والنوافذ',
    'إفراغ سلال النفايات',
    'تعبئة مستلزمات الضيافة',
  ],
  maintenance: [
    'فحص التمديدات الكهربائية',
    'معالجة التسريبات والسباكة',
    'صيانة التكييف والتبريد',
    'فحص الأجهزة والمعدات',
    'أعمال إنشائية ودهان',
    'فحص السلامة وأجهزة الإنذار',
  ],
};

/** Preset work items for a given task type key ('cleaning' | 'maintenance' |
 *  any custom category). Unknown/custom keys return an empty list. */
export function workItemPresetsFor(type: TaskType): string[] {
  return WORK_ITEM_PRESETS[type as string] ?? [];
}
