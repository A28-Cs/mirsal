// VIORA — Per-case WhatsApp message templates (Settings-managed).
//
// Lets an admin customize the WhatsApp text sent for a fixed set of guest
// lifecycle "cases" (booking confirmed, cancelled, payment received, and the
// two scheduled reminders) and have it persist so it can be revisited/edited
// any time — without touching code or redeploying.
//
// Storage: no new table. Each case is backed by ONE `AutomationRule` row with
// `isSystem: true` — the schema already models exactly this ("Pre-built
// system rule, toggle-only, cannot be deleted"). This means the ACTUAL
// sending is done entirely by the existing automation engine
// (`runAutomation`, wired at booking_created / booking_cancelled /
// payment_completed / the before_checkin+before_checkout cron) — this file
// only owns reading/writing the rule's `enabled` / `offsetHours` / message
// body.
//
// Lookup key: the case's OWN stable row id (`sys_wa_<caseKey>`).
// It used to be (isSystem: true, trigger), on the assumption that nothing else
// created isSystem rows — but prisma/seed-automation.ts ships five of them,
// on the very same triggers. So saving the "تذكير قبل الوصول" template
// overwrote sys_before_checkin_code's `send_lock_code` action with a WhatsApp
// text (the guest silently stopped receiving their door code), and re-running
// the seed overwrote the admin's saved template right back. Owning a
// dedicated row per case makes the two features independent.
//
// A case with `defaultEnabled: true` is materialised as a real row on first
// read, because the engine only ever executes rows: a default that exists
// solely in this file is shown as "on" in Settings and sends nothing.

import { prisma } from '@/lib/prisma';
import type { AutomationTrigger } from '@/types';

export type WhatsAppCaseKey =
  | 'booking_confirmed'
  | 'booking_cancelled'
  | 'booking_dates_changed'
  | 'payment_received'
  | 'checkin_reminder'
  | 'checkout_reminder';

export interface WhatsAppCaseMeta {
  key: WhatsAppCaseKey;
  trigger: AutomationTrigger;
  labelAr: string;
  descriptionAr: string;
  /** Placeholders available for this case's message body. */
  placeholders: string[];
  defaultEnabled: boolean;
  defaultBody: string;
  /** Only set for the two scheduled reminder cases. */
  defaultOffsetHours?: number;
}

export interface WhatsAppCaseTemplate {
  key: WhatsAppCaseKey;
  trigger: AutomationTrigger;
  labelAr: string;
  descriptionAr: string;
  placeholders: string[];
  enabled: boolean;
  body: string;
  offsetHours: number | null;
  ruleId: string | null;
}

const COMMON_PLACEHOLDERS = ['{{guestName}}', '{{unitNumber}}', '{{propertyName}}'];

/**
 * Guests reach VIORA through Booking.com, Airbnb and the like — the system
 * knows nothing about the language they read, so the default text carries
 * Arabic and then English, divided by this rule. An admin who edits a case in
 * Settings replaces the whole body, so their wording always wins.
 */
const BILINGUAL_SEPARATOR = '\n———\n';

export const WHATSAPP_CASES: WhatsAppCaseMeta[] = [
  {
    key: 'booking_confirmed',
    trigger: 'booking_created',
    labelAr: 'واتساب — تأكيد الحجز',
    descriptionAr: 'تُرسل تلقائياً للضيف فور تأكيد حجز جديد.',
    placeholders: [...COMMON_PLACEHOLDERS, '{{checkIn}}', '{{checkOut}}', '{{lockCode}}'],
    defaultEnabled: true,
    defaultBody:
      'أهلاً {{guestName}} 👋\n' +
      'تم تأكيد حجزك في {{propertyName}} - الوحدة {{unitNumber}}.\n' +
      'الوصول: {{checkIn}} | المغادرة: {{checkOut}}\n' +
      'نتمنى لك إقامة سعيدة\n' +
      BILINGUAL_SEPARATOR +
      'Hello {{guestName}} 👋\n' +
      'Your booking at {{propertyName}} — unit {{unitNumber}} is confirmed.\n' +
      'Check-in: {{checkIn}} | Check-out: {{checkOut}}\n' +
      'Enjoy your stay — VIORA',
  },
  {
    key: 'booking_cancelled',
    trigger: 'booking_cancelled',
    labelAr: 'واتساب — إلغاء الحجز',
    descriptionAr: 'تُرسل تلقائياً للضيف عند إلغاء حجزه.',
    placeholders: [...COMMON_PLACEHOLDERS, '{{checkIn}}', '{{checkOut}}'],
    defaultEnabled: false,
    defaultBody:
      'عزيزي {{guestName}}،\n' +
      'نأسف لإبلاغك بإلغاء حجزك في {{propertyName}} - الوحدة {{unitNumber}} ' +
      '(من {{checkIn}} إلى {{checkOut}}).\n' +
      'لأي استفسار تواصل معنا\n' +
      BILINGUAL_SEPARATOR +
      'Dear {{guestName}},\n' +
      'We are sorry to tell you that your booking at {{propertyName}} — unit {{unitNumber}} ' +
      '({{checkIn}} to {{checkOut}}) has been cancelled.\n' +
      'Contact us with any question — VIORA',
  },
  {
    key: 'booking_dates_changed',
    trigger: 'booking_dates_changed',
    labelAr: 'واتساب — تعديل تواريخ الحجز',
    descriptionAr: 'تُرسل تلقائياً للضيف عند تغيير تاريخ الوصول/المغادرة لحجزه (تمديد أو تقصير الإقامة).',
    placeholders: [...COMMON_PLACEHOLDERS, '{{checkIn}}', '{{checkOut}}'],
    defaultEnabled: true,
    defaultBody:
      'أهلاً {{guestName}} 👋\n' +
      'تم تحديث حجزك في {{propertyName}} - الوحدة {{unitNumber}}.\n' +
      'الوصول: {{checkIn}} | المغادرة: {{checkOut}}\n' +
      'لأي استفسار تواصل معنا\n' +
      BILINGUAL_SEPARATOR +
      'Hello {{guestName}} 👋\n' +
      'Your booking at {{propertyName}} — unit {{unitNumber}} has been updated.\n' +
      'Check-in: {{checkIn}} | Check-out: {{checkOut}}\n' +
      'Contact us with any question — VIORA',
  },
  {
    key: 'payment_received',
    trigger: 'payment_completed',
    labelAr: 'واتساب — استلام الدفع',
    descriptionAr: 'تُرسل تلقائياً للضيف عند اكتمال/تسوية دفعة لحجزه.',
    placeholders: [...COMMON_PLACEHOLDERS, '{{total}}'],
    defaultEnabled: false,
    defaultBody:
      'شكراً {{guestName}} 🙏\n' +
      'تم استلام دفعتك بمبلغ {{total}} لحجزك في {{propertyName}} - الوحدة {{unitNumber}}.\n' +
      BILINGUAL_SEPARATOR +
      'Thank you {{guestName}} 🙏\n' +
      'We received your payment of {{total}} for your booking at {{propertyName}} — unit {{unitNumber}}.\n' +
      '— VIORA',
  },
  {
    key: 'checkin_reminder',
    trigger: 'before_checkin',
    labelAr: 'واتساب — تذكير قبل الوصول',
    descriptionAr: 'تُرسل تلقائياً قبل موعد الوصول بعدد الساعات المحدد أدناه.',
    placeholders: [...COMMON_PLACEHOLDERS, '{{checkIn}}', '{{lockCode}}'],
    defaultEnabled: false,
    defaultOffsetHours: 24,
    defaultBody:
      'مرحباً {{guestName}} 👋\n' +
      'نذكّرك بموعد وصولك إلى {{propertyName}} - الوحدة {{unitNumber}} بتاريخ {{checkIn}}.\n' +
      'بانتظارك!\n' +
      BILINGUAL_SEPARATOR +
      'Hello {{guestName}} 👋\n' +
      'A reminder that you arrive at {{propertyName}} — unit {{unitNumber}} on {{checkIn}}.\n' +
      'We look forward to it — VIORA',
  },
  {
    key: 'checkout_reminder',
    trigger: 'before_checkout',
    labelAr: 'واتساب — تذكير قبل المغادرة',
    descriptionAr: 'تُرسل تلقائياً قبل موعد المغادرة بعدد الساعات المحدد أدناه.',
    placeholders: [...COMMON_PLACEHOLDERS, '{{checkOut}}'],
    defaultEnabled: false,
    defaultOffsetHours: 3,
    defaultBody:
      'صباح الخير {{guestName}} 👋\n' +
      'تذكير بأن موعد مغادرتك اليوم من {{propertyName}} - الوحدة {{unitNumber}} هو {{checkOut}}.\n' +
      'نتمنى أنك استمتعت بإقامتك\n' +
      BILINGUAL_SEPARATOR +
      'Good morning {{guestName}} 👋\n' +
      'A reminder that you check out of {{propertyName}} — unit {{unitNumber}} today at {{checkOut}}.\n' +
      'We hope you enjoyed your stay — VIORA',
  },
];

const CASE_BY_KEY: Record<WhatsAppCaseKey, WhatsAppCaseMeta> = Object.fromEntries(
  WHATSAPP_CASES.map((c) => [c.key, c]),
) as Record<WhatsAppCaseKey, WhatsAppCaseMeta>;

/** The dedicated AutomationRule row backing one case. */
function ruleIdFor(key: WhatsAppCaseKey): string {
  return `sys_wa_${key}`;
}

function isWhatsAppSendAction(raw: unknown): raw is { type: string; params?: { message?: unknown } } {
  return !!raw && typeof raw === 'object' && (raw as { type?: unknown }).type === 'send_message_guest';
}

function actionsFor(body: string): { type: string; params: Record<string, string> }[] {
  return [{ type: 'send_message_guest', params: { channel: 'whatsapp', message: body } }];
}

function extractMessage(actions: unknown): string | null {
  if (!Array.isArray(actions)) return null;
  const action = actions.find(isWhatsAppSendAction);
  const msg = action?.params?.message;
  return typeof msg === 'string' ? msg : null;
}

/**
 * Adopt rows written by the previous (trigger-keyed) implementation.
 *
 * Before this file owned a row per case, saving a template either overwrote a
 * seeded `sys_*` rule or — on a database where the seed had never run —
 * created a standalone row with a generated id. Those standalone rows are
 * still live and would now double-send alongside the case's own row, so their
 * content is copied across once and the original is switched off (kept, not
 * deleted, so its execution history survives).
 *
 * Any id starting with `sys_` is left alone: those are genuine seeded rules
 * (four of which share a trigger with a case), not template storage.
 */
async function adoptLegacyRows(): Promise<void> {
  const legacy = await prisma.automationRule.findMany({
    where: {
      isSystem: true,
      trigger: { in: WHATSAPP_CASES.map((c) => c.trigger) },
      NOT: { id: { startsWith: 'sys_' } },
    },
  });
  if (legacy.length === 0) return;

  for (const meta of WHATSAPP_CASES) {
    const row = legacy.find((r) => r.trigger === meta.trigger);
    if (!row) continue;
    const target = ruleIdFor(meta.key);
    const marker = `(استُبدلت بـ ${target})`;
    if (row.description?.includes(marker)) continue; // already adopted — idempotent

    const already = await prisma.automationRule.findUnique({ where: { id: target } });
    if (!already) {
      await prisma.automationRule.create({
        data: {
          id: target,
          name: meta.labelAr,
          description: meta.descriptionAr,
          trigger: meta.trigger,
          isSystem: true,
          enabled: row.enabled,
          offsetHours: row.offsetHours ?? meta.defaultOffsetHours ?? null,
          actions: actionsFor(extractMessage(row.actions) ?? meta.defaultBody),
          conditions: {},
        },
      });
    }
    // `updateMany` + a `NOT contains marker` guard (rather than `update`) so a
    // concurrent call that read the same pre-marker `row.description` can't
    // re-append the marker — it becomes a no-op instead of a duplicate.
    await prisma.automationRule.updateMany({
      where: { id: row.id, NOT: { description: { contains: marker } } },
      data: { enabled: false, description: `${row.description ?? ''} ${marker}`.trim() },
    });
  }
}

/**
 * Materialise the rows for cases that ship enabled by default.
 *
 * The engine executes rows, not defaults — so a case shown as "on" in Settings
 * with no row behind it sends nothing, which is precisely what happened to the
 * booking-confirmation WhatsApp message: it silently never sent on any
 * environment where an admin hadn't yet opened Settings → WhatsApp templates
 * (the only other caller of this function), because nothing else ever created
 * the row. Exported so `runAutomation('booking_created', ...)` can also call
 * it — self-healing the row on the very first booking, independent of anyone
 * visiting Settings first.
 */
export async function ensureDefaultRows(): Promise<void> {
  for (const meta of WHATSAPP_CASES) {
    if (!meta.defaultEnabled) continue;
    await prisma.automationRule
      .upsert({
        where: { id: ruleIdFor(meta.key) },
        update: {}, // never touch an existing row — the admin owns it
        create: {
          id: ruleIdFor(meta.key),
          name: meta.labelAr,
          description: meta.descriptionAr,
          trigger: meta.trigger,
          isSystem: true,
          enabled: true,
          offsetHours: meta.defaultOffsetHours ?? null,
          actions: actionsFor(meta.defaultBody),
          conditions: {},
        },
      })
      .catch(() => null);
  }
}

/** Fetch all 5 case templates, merging saved rows with defaults for unsaved ones. */
export async function getWhatsAppCaseTemplates(): Promise<WhatsAppCaseTemplate[]> {
  await adoptLegacyRows();
  await ensureDefaultRows();
  const rows = await prisma.automationRule.findMany({
    where: { id: { in: WHATSAPP_CASES.map((c) => ruleIdFor(c.key)) } },
  });
  const rowById = new Map(rows.map((r) => [r.id, r]));

  return WHATSAPP_CASES.map((meta) => {
    const row = rowById.get(ruleIdFor(meta.key));
    return {
      key: meta.key,
      trigger: meta.trigger,
      labelAr: meta.labelAr,
      descriptionAr: meta.descriptionAr,
      placeholders: meta.placeholders,
      // With no row, nothing is scheduled to send — so report the case as off
      // rather than advertising a default the engine will never run.
      enabled: row?.enabled ?? false,
      body: (row ? extractMessage(row.actions) : null) ?? meta.defaultBody,
      offsetHours: row?.offsetHours ?? meta.defaultOffsetHours ?? null,
      ruleId: row?.id ?? null,
    };
  });
}

export interface SetWhatsAppCaseTemplateInput {
  enabled: boolean;
  body: string;
  /** Only meaningful for checkin_reminder / checkout_reminder. */
  offsetHours?: number;
}

export class InvalidWhatsAppCaseTemplateError extends Error {}

/** Create or update the system AutomationRule backing a WhatsApp case template. */
export async function setWhatsAppCaseTemplate(
  key: WhatsAppCaseKey,
  input: SetWhatsAppCaseTemplateInput,
): Promise<WhatsAppCaseTemplate> {
  const meta = CASE_BY_KEY[key];
  if (!meta) throw new InvalidWhatsAppCaseTemplateError('حالة غير معروفة');

  const body = input.body.trim();
  if (input.enabled && !body) {
    throw new InvalidWhatsAppCaseTemplateError('نص الرسالة مطلوب لتفعيل هذه الحالة');
  }

  const offsetHours =
    meta.defaultOffsetHours !== undefined
      ? (typeof input.offsetHours === 'number' && input.offsetHours >= 0
          ? input.offsetHours
          : meta.defaultOffsetHours)
      : undefined;

  const actions = actionsFor(body || meta.defaultBody);

  // Keyed on this case's own row id, so it can never overwrite a seeded system
  // rule that happens to share the trigger.
  const row = await prisma.automationRule.upsert({
    where: { id: ruleIdFor(key) },
    update: {
      enabled: input.enabled,
      ...(offsetHours !== undefined ? { offsetHours } : {}),
      actions,
      conditions: {},
    },
    create: {
      id: ruleIdFor(key),
      name: meta.labelAr,
      description: meta.descriptionAr,
      trigger: meta.trigger,
      isSystem: true,
      enabled: input.enabled,
      ...(offsetHours !== undefined ? { offsetHours } : {}),
      actions,
      conditions: {},
    },
  });

  return {
    key: meta.key,
    trigger: meta.trigger,
    labelAr: meta.labelAr,
    descriptionAr: meta.descriptionAr,
    placeholders: meta.placeholders,
    enabled: row.enabled,
    body: extractMessage(row.actions) ?? meta.defaultBody,
    offsetHours: row.offsetHours ?? meta.defaultOffsetHours ?? null,
    ruleId: row.id,
  };
}
