// VIORA — Automation trigger metadata
//
// Arabic labels + descriptions for each trigger, and which triggers are
// time-scheduled (run by cron) vs. event-driven (run inline). The rule builder
// and the automations page read from here.

import type { AutomationTrigger } from '@/types';

export interface TriggerDefinition {
  trigger: AutomationTrigger;
  labelAr: string;
  descriptionAr: string;
  /** Scheduled triggers fire from the cron endpoint with an hours offset. */
  scheduled: boolean;
}

export const TRIGGER_DEFINITIONS: TriggerDefinition[] = [
  {
    trigger: 'booking_created',
    labelAr: 'عند إنشاء حجز جديد',
    descriptionAr: 'يعمل فور إضافة حجز جديد للنظام.',
    scheduled: false,
  },
  {
    trigger: 'booking_checked_in',
    labelAr: 'عند تسجيل دخول الضيف',
    descriptionAr: 'يعمل عند تغيير حالة الحجز إلى «تسجيل دخول».',
    scheduled: false,
  },
  {
    trigger: 'booking_checked_out',
    labelAr: 'عند مغادرة الضيف (خروج)',
    descriptionAr: 'يعمل عند تغيير حالة الحجز إلى «مغادرة».',
    scheduled: false,
  },
  {
    trigger: 'booking_cancelled',
    labelAr: 'عند إلغاء الحجز',
    descriptionAr: 'يعمل عند تغيير حالة الحجز إلى «ملغي».',
    scheduled: false,
  },
  {
    trigger: 'payment_completed',
    labelAr: 'عند اكتمال الدفع',
    descriptionAr: 'يعمل عند نجاح دفع مرتبط بحجز.',
    scheduled: false,
  },
  {
    trigger: 'task_completed',
    labelAr: 'عند اكتمال مهمة',
    descriptionAr: 'يعمل عند إتمام مهمة نظافة/صيانة.',
    scheduled: false,
  },
  {
    trigger: 'before_checkin',
    labelAr: 'قبل موعد الدخول',
    descriptionAr: 'مجدول: يعمل قبل تاريخ دخول الضيف بعدد ساعات تحدده.',
    scheduled: true,
  },
  {
    trigger: 'before_checkout',
    labelAr: 'قبل موعد المغادرة',
    descriptionAr: 'مجدول: يعمل قبل تاريخ مغادرة الضيف بعدد ساعات تحدده.',
    scheduled: true,
  },
];

export const TRIGGER_MAP: Record<AutomationTrigger, TriggerDefinition> = Object.fromEntries(
  TRIGGER_DEFINITIONS.map((t) => [t.trigger, t]),
) as Record<AutomationTrigger, TriggerDefinition>;

export function triggerLabelAr(trigger: AutomationTrigger): string {
  return TRIGGER_MAP[trigger]?.labelAr ?? trigger;
}

export function isScheduledTrigger(trigger: AutomationTrigger): boolean {
  return TRIGGER_MAP[trigger]?.scheduled ?? false;
}
