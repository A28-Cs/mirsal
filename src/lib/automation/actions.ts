// VIORA — Automation action registry
//
// Each automation action is defined once here: its Arabic label, the params an
// operator can configure in the rule builder, and the executor that performs
// the side-effect when a rule fires. Executors run server-side inside the
// engine and must NEVER throw — they return an ActionResult describing the
// outcome (which becomes part of the AutomationLog audit trail).

import { prisma } from '@/lib/prisma';
import { dispatchMessage } from '@/lib/messages/send';
import { createNotification, propertyScope, safeNotify } from '@/lib/notifications/create';
import { createPaymentLinkForBooking } from '@/lib/payments/create';
import type { Booking } from '@/types';
import type { AutomationActionType } from '@/types';

/** Context handed to every action executor when a rule fires. */
export interface ActionContext {
  /** The booking that triggered the rule (most triggers are booking-based). */
  booking: Booking;
  /** Cached unit number for nicer messages. */
  unitNumber?: string;
  /** Cached property name. */
  propertyName?: string;
  /**
   * The operating company that owns `booking.propertyId`, or null for an
   * owner-registered property with no operating company. Scopes any
   * notification an action creates — without it the create_notification
   * action broadcast one tenant's automation alerts to every other tenant.
   */
  companyId?: string | null;
  /** Per-action params configured on the rule. */
  params: Record<string, unknown>;
}

export interface ActionResult {
  ok: boolean;
  detail: string;
}

/** Describes a configurable param shown in the rule builder UI. */
export interface ActionParamSpec {
  key: string;
  labelAr: string;
  type: 'text' | 'textarea' | 'select' | 'number';
  required?: boolean;
  options?: { value: string; labelAr: string }[];
  placeholderAr?: string;
  /** Default value when the operator doesn't override it. */
  default?: string | number;
}

export interface ActionDefinition {
  type: AutomationActionType;
  labelAr: string;
  descriptionAr: string;
  /** Configurable params for the rule builder. */
  params: ActionParamSpec[];
  execute: (ctx: ActionContext) => Promise<ActionResult>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Replace {{guestName}}, {{unitNumber}}, {{checkIn}}... placeholders. */
export function renderTemplate(tpl: string, ctx: ActionContext): string {
  const b = ctx.booking;
  const map: Record<string, string> = {
    guestName: b.guestName,
    guestPhone: b.guestPhone,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    unitNumber: ctx.unitNumber ?? '',
    propertyName: ctx.propertyName ?? '',
    lockCode: b.smartLockCode ?? '',
    total: String(b.totalAmount ?? ''),
  };
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => map[k] ?? '');
}

function str(params: Record<string, unknown>, key: string, fallback = ''): string {
  const v = params[key];
  return typeof v === 'string' && v.trim() ? v : fallback;
}

/**
 * Build the `created` audit row for a task an automation rule is about to
 * create.
 *
 * TaskAudit.actorId is a hard foreign key to users.id. Both task actions used
 * to stamp the literal string 'system', which matches no user, so EVERY
 * rule-created task violated the constraint — and because the executor's own
 * try/catch turns that into a plain `{ ok: false }` line in the automation
 * log, the operator saw a red entry and no task, with nothing pointing at the
 * real cause. Same bug (and same fix) as lib/channels/logistics.ts.
 *
 * Resolve a real user; if there isn't one, create the task with NO audit row —
 * losing the audit line is survivable, losing the task is not.
 */
async function automationAuditLog(booking: Booking, note: string) {
  const actorId = booking.operatorId || booking.ownerId;
  const actor = actorId
    ? await prisma.user
        .findUnique({ where: { id: actorId }, select: { id: true, name: true, role: true } })
        .catch(() => null)
    : null;
  if (!actor) return undefined;
  return {
    create: [
      {
        action: 'created' as const,
        toStatus: 'new' as const,
        actorId: actor.id,
        actorName: `${actor.name} — عبر الأتمتة`,
        actorRole: actor.role,
        note,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Action definitions
// ---------------------------------------------------------------------------

const PRIORITY_OPTIONS = [
  { value: 'urgent', labelAr: 'عاجلة' },
  { value: 'high', labelAr: 'عالية' },
  { value: 'medium', labelAr: 'متوسطة' },
  { value: 'low', labelAr: 'منخفضة' },
];

const CHANNEL_OPTIONS = [
  { value: 'sms', labelAr: 'رسالة نصية (SMS)' },
  { value: 'whatsapp', labelAr: 'واتساب' },
  { value: 'email', labelAr: 'بريد إلكتروني' },
];

// Channels that deliver to a phone number (vs. email). WhatsApp + SMS both use
// the guest's phone; only email uses the email address / a subject line.
type MsgChannel = 'sms' | 'whatsapp' | 'email';

export const ACTION_DEFINITIONS: ActionDefinition[] = [
  {
    type: 'create_cleaning_task',
    labelAr: 'إنشاء مهمة نظافة',
    descriptionAr: 'ينشئ مهمة تنظيف للوحدة تلقائياً ويسندها لشركة النظافة إن حُددت.',
    params: [
      { key: 'title', labelAr: 'عنوان المهمة', type: 'text', placeholderAr: 'تنظيف بعد المغادرة', default: 'تنظيف بعد مغادرة الضيف' },
      { key: 'priority', labelAr: 'الأولوية', type: 'select', options: PRIORITY_OPTIONS, default: 'high' },
      { key: 'company', labelAr: 'شركة النظافة (اختياري)', type: 'text', placeholderAr: 'اسم الشركة' },
    ],
    async execute(ctx) {
      try {
        const b = ctx.booking;
        const auditLog = await automationAuditLog(b, 'إنشاء تلقائي عبر قاعدة أتمتة');
        await prisma.task.create({
          data: {
            type: 'cleaning',
            unitId: b.unitId,
            propertyId: b.propertyId,
            bookingId: b.id,
            status: 'new',
            priority: (str(ctx.params, 'priority', 'high') as 'urgent' | 'high' | 'medium' | 'low'),
            title: renderTemplate(str(ctx.params, 'title', 'تنظيف بعد مغادرة الضيف'), ctx),
            description: `أُنشئت تلقائياً عبر الأتمتة للحجز ${b.guestName}`,
            // Without the operating company the task is invisible to the
            // operator's own task list (taskWhere scopes by companyId), same
            // as the built-in checkout task in lib/automation/cleaning.ts.
            companyId: ctx.companyId ?? null,
            assignedCompany: str(ctx.params, 'company') || null,
            scheduledDate: new Date(b.checkOut),
            createdBy: b.operatorId || b.ownerId,
            ...(auditLog ? { auditLog } : {}),
          },
        });
        return { ok: true, detail: 'تم إنشاء مهمة نظافة' };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : 'فشل إنشاء المهمة' };
      }
    },
  },
  {
    type: 'create_maintenance_task',
    labelAr: 'إنشاء مهمة صيانة',
    descriptionAr: 'ينشئ مهمة صيانة للوحدة تلقائياً.',
    params: [
      { key: 'title', labelAr: 'عنوان المهمة', type: 'text', placeholderAr: 'فحص دوري', default: 'فحص صيانة' },
      { key: 'priority', labelAr: 'الأولوية', type: 'select', options: PRIORITY_OPTIONS, default: 'medium' },
      { key: 'company', labelAr: 'شركة الصيانة (اختياري)', type: 'text', placeholderAr: 'اسم الشركة' },
    ],
    async execute(ctx) {
      try {
        const b = ctx.booking;
        const auditLog = await automationAuditLog(b, 'إنشاء تلقائي عبر قاعدة أتمتة');
        await prisma.task.create({
          data: {
            type: 'maintenance',
            unitId: b.unitId,
            propertyId: b.propertyId,
            bookingId: b.id,
            status: 'new',
            priority: (str(ctx.params, 'priority', 'medium') as 'urgent' | 'high' | 'medium' | 'low'),
            title: renderTemplate(str(ctx.params, 'title', 'فحص صيانة'), ctx),
            description: `أُنشئت تلقائياً عبر الأتمتة للحجز ${b.guestName}`,
            companyId: ctx.companyId ?? null,
            assignedCompany: str(ctx.params, 'company') || null,
            scheduledDate: new Date(b.checkOut),
            createdBy: b.operatorId || b.ownerId,
            ...(auditLog ? { auditLog } : {}),
          },
        });
        return { ok: true, detail: 'تم إنشاء مهمة صيانة' };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : 'فشل إنشاء المهمة' };
      }
    },
  },
  {
    type: 'send_message_guest',
    labelAr: 'إرسال رسالة للضيف',
    descriptionAr: 'يرسل رسالة (نصية/بريد) لرقم/بريد الضيف. يدعم المتغيرات مثل {{guestName}}.',
    params: [
      { key: 'channel', labelAr: 'القناة', type: 'select', options: CHANNEL_OPTIONS, default: 'sms' },
      {
        key: 'message',
        labelAr: 'نص الرسالة',
        type: 'textarea',
        required: true,
        placeholderAr: 'مرحباً {{guestName}}، نتطلع لاستضافتك في وحدة {{unitNumber}}',
        default: 'مرحباً {{guestName}}، تم تأكيد حجزك في وحدة {{unitNumber}}. تاريخ الدخول {{checkIn}}.',
      },
      { key: 'subject', labelAr: 'عنوان البريد (للبريد فقط)', type: 'text', placeholderAr: 'تأكيد الحجز' },
    ],
    async execute(ctx) {
      try {
        const b = ctx.booking;
        const channel = str(ctx.params, 'channel', 'sms') as MsgChannel;
        const to = channel === 'email' ? b.guestEmail : b.guestPhone;
        if (!to) return { ok: false, detail: `لا يوجد ${channel === 'email' ? 'بريد' : 'رقم'} للضيف` };
        const body = renderTemplate(str(ctx.params, 'message'), ctx);
        const res = await dispatchMessage({
          channel,
          to,
          subject: channel === 'email' ? renderTemplate(str(ctx.params, 'subject', 'رسالة من VIORA'), ctx) : undefined,
          body,
          bookingId: b.id,
        });
        return res.ok
          ? { ok: true, detail: `أُرسلت رسالة للضيف (${channel})` }
          : { ok: false, detail: res.error || 'فشل الإرسال' };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : 'فشل الإرسال' };
      }
    },
  },
  {
    type: 'send_message_cleaning',
    labelAr: 'إشعار شركة النظافة',
    descriptionAr: 'يرسل رسالة لرقم/بريد شركة النظافة لإبلاغها بالمهمة الجديدة.',
    params: [
      { key: 'channel', labelAr: 'القناة', type: 'select', options: CHANNEL_OPTIONS, default: 'sms' },
      { key: 'to', labelAr: 'رقم/بريد شركة النظافة', type: 'text', required: true, placeholderAr: '05xxxxxxxx' },
      {
        key: 'message',
        labelAr: 'نص الرسالة',
        type: 'textarea',
        required: true,
        placeholderAr: 'مطلوب تنظيف وحدة {{unitNumber}} في {{propertyName}} بتاريخ {{checkOut}}',
        default: 'مطلوب تنظيف وحدة {{unitNumber}} ({{propertyName}}) بعد مغادرة الضيف بتاريخ {{checkOut}}.',
      },
    ],
    async execute(ctx) {
      try {
        const channel = str(ctx.params, 'channel', 'sms') as MsgChannel;
        const to = str(ctx.params, 'to');
        if (!to) return { ok: false, detail: 'لم يُحدّد رقم/بريد شركة النظافة' };
        const body = renderTemplate(str(ctx.params, 'message'), ctx);
        const res = await dispatchMessage({
          channel,
          to,
          subject: channel === 'email' ? 'مهمة تنظيف جديدة' : undefined,
          body,
          bookingId: ctx.booking.id,
        });
        return res.ok
          ? { ok: true, detail: 'أُرسل إشعار لشركة النظافة' }
          : { ok: false, detail: res.error || 'فشل الإرسال' };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : 'فشل الإرسال' };
      }
    },
  },
  {
    type: 'send_lock_code',
    labelAr: 'إرسال كود القفل للضيف',
    descriptionAr: 'يرسل كود القفل الذكي المخزّن على الحجز إلى الضيف (إن وُجد).',
    params: [
      { key: 'channel', labelAr: 'القناة', type: 'select', options: CHANNEL_OPTIONS, default: 'sms' },
      {
        key: 'message',
        labelAr: 'نص الرسالة',
        type: 'textarea',
        default: 'مرحباً {{guestName}}، كود الدخول لوحدتك هو: {{lockCode}}. يعمل من {{checkIn}}.',
      },
    ],
    async execute(ctx) {
      try {
        const b = ctx.booking;
        if (!b.smartLockCode) return { ok: false, detail: 'لا يوجد كود قفل على الحجز' };
        const channel = str(ctx.params, 'channel', 'sms') as MsgChannel;
        const to = channel === 'email' ? b.guestEmail : b.guestPhone;
        if (!to) return { ok: false, detail: `لا يوجد ${channel === 'email' ? 'بريد' : 'رقم'} للضيف` };
        const body = renderTemplate(
          str(ctx.params, 'message', 'كود الدخول: {{lockCode}}'),
          ctx,
        );
        const res = await dispatchMessage({
          channel,
          to,
          subject: channel === 'email' ? 'كود الدخول لوحدتك' : undefined,
          body,
          bookingId: b.id,
        });
        return res.ok
          ? { ok: true, detail: 'أُرسل كود القفل للضيف' }
          : { ok: false, detail: res.error || 'فشل الإرسال' };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : 'فشل الإرسال' };
      }
    },
  },
  {
    type: 'send_payment_link',
    labelAr: 'إنشاء وإرسال رابط دفع',
    descriptionAr: 'ينشئ رابط دفع (Tap) للحجز تلقائياً ويرسله للضيف عبر البريد — نفس منطق زر "إنشاء رابط دفع" اليدوي. الحجوزات المباشرة تحصل على رابطها تلقائياً عند الإنشاء، فلا يُنشأ رابط ثانٍ ما دام الأول قابلاً للدفع.',
    params: [
      {
        key: 'amount',
        labelAr: 'مبلغ مخصص بالريال (اختياري — الافتراضي: المبلغ المتبقي)',
        type: 'number',
        placeholderAr: '500',
      },
    ],
    async execute(ctx) {
      try {
        const b = ctx.booking;
        // Rules saved before the single-payment change still carry a
        // `params.type` (عربون / متبقي / كامل) — deliberately ignored: a link
        // always collects the outstanding balance, or `amount` as a custom charge.
        //
        // One wrinkle: the old rule-builder rendered the amount field for
        // EVERY type, not only 'custom' (its label said "only when custom is
        // selected", but nothing enforced that) — so a rule saved as
        // e.g. {type:'deposit', amount:'500'} is a real, currently-live shape
        // where the amount was NEVER meant to be charged; the old executor's
        // 'deposit' branch ignored it outright. Preserve that: only a legacy
        // type of 'custom' (or no type at all, i.e. a rule saved after this
        // change) lets a stored amount take effect.
        const legacyType = typeof ctx.params.type === 'string' ? ctx.params.type : undefined;
        const amountMajor = !legacyType || legacyType === 'custom' ? Number(ctx.params.amount) : NaN;
        const amountMinor =
          Number.isFinite(amountMajor) && amountMajor > 0 ? Math.round(amountMajor * 100) : undefined;
        // No incoming HTTP request in the automation context (no headers to
        // derive an origin from) — fall back straight to APP_BASE_URL, same
        // as priority #1 in the manual POST /api/payments flow.
        const result = await createPaymentLinkForBooking({
          bookingId: b.id,
          amount: amountMinor,
          createdName: 'الأتمتة',
          baseUrl: process.env.APP_BASE_URL || '',
        });
        // ONE link per booking: direct bookings already get theirs minted by
        // POST /api/bookings itself, so hitting this is the expected outcome
        // for a booking_created rule — not a failure to alarm anyone about.
        if (!result.ok && result.error === 'active_link_exists') {
          return { ok: true, detail: 'يوجد رابط دفع قابل للدفع بالفعل لهذا الحجز — لم يُنشأ رابط جديد' };
        }
        if (!result.ok) return { ok: false, detail: `تعذّر إنشاء رابط الدفع: ${result.error}` };
        return {
          ok: true,
          detail:
            result.sentChannels.length > 0
              ? 'أُنشئ رابط الدفع وأُرسل للضيف عبر البريد'
              : 'أُنشئ رابط الدفع (لم يُرسل — لا يوجد بريد إلكتروني للضيف)',
        };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : 'فشل إنشاء رابط الدفع' };
      }
    },
  },
  {
    type: 'create_notification',
    labelAr: 'تنبيه داخل النظام',
    descriptionAr: 'ينشئ تنبيهاً داخلياً يظهر في جرس الإشعارات.',
    params: [
      { key: 'message', labelAr: 'نص التنبيه', type: 'text', required: true, placeholderAr: 'حجز {{guestName}} يحتاج متابعة' },
    ],
    async execute(ctx) {
      const msg = renderTemplate(str(ctx.params, 'message', 'حدث أتمتة'), ctx);
      await safeNotify(() =>
        createNotification({
          type: 'booking_new',
          title: 'Automation',
          titleAr: 'أتمتة',
          message: msg,
          messageAr: msg,
          actionUrl: '/bookings',
          audience: 'company',
          ...propertyScope(ctx.booking.propertyId, ctx.companyId),
        }),
      );
      return { ok: true, detail: 'تم إنشاء تنبيه' };
    },
  },
];

export const ACTION_MAP: Record<AutomationActionType, ActionDefinition> = Object.fromEntries(
  ACTION_DEFINITIONS.map((a) => [a.type, a]),
) as Record<AutomationActionType, ActionDefinition>;

export function actionLabelAr(type: AutomationActionType): string {
  return ACTION_MAP[type]?.labelAr ?? type;
}
