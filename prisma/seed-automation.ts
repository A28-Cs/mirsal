// VIORA — System automation rules seed (idempotent)
//
// Ships the pre-built "ready" rules the operator can toggle on/off. Safe to run
// repeatedly: each system rule is upserted by a stable id, so re-running never
// creates duplicates and never clobbers the operator's enabled/disabled choice
// for existing rules (we only set fields on create).
//
// Run with:  npx tsx prisma/seed-automation.ts

import { PrismaClient, type AutomationTrigger } from '@prisma/client';

const prisma = new PrismaClient();

interface SystemRule {
  id: string;
  name: string;
  description: string;
  trigger: AutomationTrigger;
  enabled: boolean;
  offsetHours?: number;
  actions: { type: string; params: Record<string, unknown> }[];
  conditions?: Record<string, unknown>;
}

const SYSTEM_RULES: SystemRule[] = [
  {
    id: 'sys_checkout_cleaning',
    name: 'خروج الضيف ← مهمة نظافة + إشعار الشركة',
    description: 'عند مغادرة الضيف، تُنشأ مهمة تنظيف للوحدة تلقائياً ويُرسل تنبيه لشركة النظافة.',
    trigger: 'booking_checked_out',
    enabled: true,
    actions: [
      {
        type: 'create_cleaning_task',
        params: { title: 'تنظيف بعد مغادرة الضيف', priority: 'high' },
      },
      {
        type: 'create_notification',
        params: { message: 'مطلوب تنظيف وحدة {{unitNumber}} بعد مغادرة {{guestName}}' },
      },
    ],
  },
  {
    id: 'sys_new_booking_welcome',
    name: 'حجز جديد ← رسالة ترحيب إضافية للضيف',
    description:
      'رسالة ترحيب إضافية عند إنشاء حجز. ملاحظة: النظام يرسل رسالة ترحيب أساسية (مع كود الدخول) تلقائياً عند كل حجز، لذلك هذه القاعدة معطّلة افتراضياً لتجنّب التكرار — فعّلها فقط إذا أردت رسالة مختلفة.',
    trigger: 'booking_created',
    enabled: false,
    actions: [
      {
        type: 'send_message_guest',
        params: {
          channel: 'sms',
          message:
            'مرحباً {{guestName}}، تم تأكيد حجزك في وحدة {{unitNumber}}. تاريخ الدخول {{checkIn}} والمغادرة {{checkOut}}. بانتظارك!',
        },
      },
    ],
  },
  {
    id: 'sys_before_checkin_code',
    name: 'قبل الدخول بيوم ← إرسال كود القفل',
    description: 'قبل موعد دخول الضيف بـ 24 ساعة، يُرسل كود القفل الذكي للضيف تلقائياً (مجدول).',
    trigger: 'before_checkin',
    enabled: false, // off by default: needs the scheduled cron to be running
    offsetHours: 24,
    actions: [
      {
        type: 'send_lock_code',
        params: {
          channel: 'sms',
          message: 'مرحباً {{guestName}}، كود الدخول لوحدتك {{unitNumber}} هو: {{lockCode}}. يعمل من تاريخ {{checkIn}}.',
        },
      },
    ],
  },
  {
    id: 'sys_payment_paid_receipt',
    name: 'اكتمال الدفع ← تأكيد للضيف',
    description: 'عند نجاح الدفع، تُرسل رسالة تأكيد استلام المبلغ للضيف.',
    trigger: 'payment_completed',
    enabled: true,
    actions: [
      {
        type: 'send_message_guest',
        params: {
          channel: 'sms',
          message: 'شكراً {{guestName}}، تم استلام دفعتك لحجز وحدة {{unitNumber}}. نتطلع لاستضافتك!',
        },
      },
    ],
  },
  {
    id: 'sys_before_checkout_reminder',
    name: 'قبل المغادرة ← تذكير الضيف',
    description: 'قبل موعد مغادرة الضيف بـ 3 ساعات، يُرسل تذكير بموعد تسجيل الخروج (مجدول).',
    trigger: 'before_checkout',
    enabled: false,
    offsetHours: 3,
    actions: [
      {
        type: 'send_message_guest',
        params: {
          channel: 'sms',
          message: 'تذكير: موعد مغادرتك اليوم {{checkOut}}. نتمنى لك إقامة سعيدة في {{propertyName}}.',
        },
      },
    ],
  },
];

async function main() {
  console.log('🔧 Seeding system automation rules...');
  for (const r of SYSTEM_RULES) {
    await prisma.automationRule.upsert({
      where: { id: r.id },
      // On update we only refresh the descriptive/definition fields, NOT the
      // operator-controlled `enabled` flag, so toggles are preserved.
      update: {
        name: r.name,
        description: r.description,
        trigger: r.trigger,
        offsetHours: r.offsetHours ?? null,
        actions: r.actions as unknown as object,
        conditions: (r.conditions ?? {}) as unknown as object,
        isSystem: true,
      },
      create: {
        id: r.id,
        name: r.name,
        description: r.description,
        trigger: r.trigger,
        enabled: r.enabled,
        isSystem: true,
        offsetHours: r.offsetHours ?? null,
        actions: r.actions as unknown as object,
        conditions: (r.conditions ?? {}) as unknown as object,
      },
    });
    console.log(`  ✓ ${r.name}`);
  }
  console.log(`✅ ${SYSTEM_RULES.length} system automation rules ready.`);
}

main()
  .catch((e) => {
    console.error('❌ Automation seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
