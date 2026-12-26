// VIORA — notification creation + event templates
//
// Centralises creating DB-backed in-app notifications and the bilingual
// templates for each system event. Helpers are intentionally fire-and-forget
// safe: callers may await them, but a failure here must never break the
// triggering operation (booking creation, task assignment, ...). Use
// `safeNotify` to swallow errors with a server-side log.

import { prisma } from '@/lib/prisma';
import { sendPushToUser } from '@/lib/push/send';
import type { NotificationType, TaskType } from '@/types';

/**
 * The dashboard a task-related notification should deep-link to. Since the
 * dedicated /maintenance dashboard was merged into the task workspace
 * (2026-08-22) both types land on /tasks — a maintenance alert just arrives
 * with the type filter preselected, so the recipient still opens straight onto
 * the tickets the alert is about. Notification rows written BEFORE the merge
 * still carry the bare '/maintenance' link; that path is kept alive as a
 * redirect to this same URL.
 */
export function taskDashboardUrl(type: TaskType | undefined): string {
  return type === 'maintenance' ? '/tasks?type=maintenance' : '/tasks';
}

/** The bilingual body of a notification, with no bearing on who can see it. */
export interface NotificationContent {
  type: NotificationType;
  title: string;
  titleAr: string;
  message: string;
  messageAr: string;
  actionUrl?: string;
}

/**
 * Who a notification reaches. Every notification MUST declare one — that is
 * the whole point of modelling this as a discriminated union rather than an
 * optional `userId`.
 *
 * The old shape was `userId?: string | null`, where leaving it out silently
 * produced a platform-wide broadcast. Every operational alert in the app took
 * that default, so a booking alert naming a guest and unit ("حجز جديد باسم
 * فلان — الوحدة 12") was rendered in the notification bell of every operating
 * company on the platform, not just the one the booking belonged to.
 *
 * With a union, a call site that fails to state its audience does not silently
 * broadcast — it fails to compile. Adding a notification to a new route now
 * forces the same decision this fix had to make retroactively in 17 places.
 *
 *   'user'     -> one person. Also the only form that sends a device push.
 *   'company'  -> one operating company's staff, plus the owner of
 *                 `propertyId` when given. Never crosses a tenant boundary.
 *   'platform' -> platform admins only: company signups, subscription and
 *                 billing events, trial requests, sales leads.
 *
 * The `?: never` members are what make the union exclusive, so passing e.g.
 * both `userId` and `companyId` is rejected instead of quietly ignored.
 */
export type NotificationAudience =
  | { audience: 'user'; userId: string; companyId?: never; propertyId?: never }
  | {
      audience: 'company';
      companyId: string;
      /** Set when the event concerns one property — grants its OWNER visibility. */
      propertyId?: string | null;
      userId?: never;
    }
  // A property an owner self-registered has no operating company at all
  // (`Property.companyId` is nullable — see the schema). Its events still
  // belong to exactly one tenant: the owner. Naming the property is therefore
  // REQUIRED in this variant, so a company-less broadcast can still be scoped
  // to someone rather than falling into a hole no filter matches.
  | { audience: 'company'; companyId: null; propertyId: string; userId?: never }
  | { audience: 'platform'; userId?: never; companyId?: never; propertyId?: never };

export type CreateNotificationInput = NotificationContent & NotificationAudience;

/**
 * Address a notification to a specific user when we have one, and fall back to
 * platform admins when we don't.
 *
 * Used by billing/subscription events that target a tenant company's manager:
 * if that company has no manager account, the event still needs to reach
 * someone, and the only correct someone is a platform admin. The old code
 * wrote `userId: manager?.id ?? null` here, and that null was an
 * everyone-on-the-platform broadcast. Never use this for operational events —
 * those belong to a company and should use `audience: 'company'`.
 */
export function personalOrPlatform(
  userId: string | null | undefined,
): NotificationAudience {
  return userId ? { audience: 'user', userId } : { audience: 'platform' };
}

/**
 * Create a single notification row, and — when it targets a specific user
 * (not a broadcast) — push it to their registered devices too. This is the
 * single funnel every notification in the app goes through, so every call
 * site (task assign/distribute, booking alerts, ...) gets real push for free
 * without touching each one individually. The push send never blocks or
 * throws: a missing/unconfigured provider just no-ops (see sendPushToUser).
 *
 * The audience fields written here are what `notificationWhere()` reads back
 * to scope the bell; see src/lib/auth/scope.ts.
 */
export async function createNotification(input: CreateNotificationInput) {
  const created = await prisma.notification.create({
    data: {
      type: input.type,
      title: input.title,
      titleAr: input.titleAr,
      message: input.message,
      messageAr: input.messageAr,
      actionUrl: input.actionUrl ?? null,
      audience: input.audience,
      userId: input.audience === 'user' ? input.userId : null,
      companyId: input.audience === 'company' ? input.companyId : null,
      propertyId: input.audience === 'company' ? (input.propertyId ?? null) : null,
    },
  });

  if (input.audience === 'user') {
    await sendPushToUser(input.userId, {
      title: input.titleAr,
      body: input.messageAr,
      data: {
        type: input.type,
        actionUrl: input.actionUrl ?? '',
      },
    });
  }

  return created;
}

/**
 * The company + property a broadcast belongs to. Templates for operational
 * events take this so the scope is supplied at the call site, where the
 * property is actually in hand, rather than being forgotten downstream.
 */
export type CompanyScope =
  /** The operating company that owns the property this event is about. */
  | { companyId: string; propertyId?: string | null }
  /** No operating company (owner-registered property) — the property is required. */
  | { companyId: null; propertyId: string };

/**
 * Build a `CompanyScope` from a property. Almost every operational event is
 * about a property, and `Property.companyId` is nullable (owner-registered
 * properties have no operating company), so this is the one place that decides
 * which arm of the union applies instead of every call site repeating it.
 */
export function propertyScope(
  propertyId: string,
  companyId: string | null | undefined,
): CompanyScope {
  return companyId ? { companyId, propertyId } : { companyId: null, propertyId };
}

/**
 * Run a notification side-effect without ever throwing into the caller.
 * Logs failures server-side. Use to wrap createNotification in API routes.
 */
export async function safeNotify(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(
      '[notifications] failed to create notification:',
      err instanceof Error ? err.message : err,
    );
  }
}

// ---------------------------------------------------------------------------
// Event templates — bilingual title/message for each notification type.
// ---------------------------------------------------------------------------

export function newBookingNotification(args: {
  guestName: string;
  unitNumber: string;
  checkIn: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'booking_new',
    title: 'New booking',
    titleAr: 'حجز جديد',
    message: `New booking for ${args.guestName} — unit ${args.unitNumber}, check-in ${args.checkIn}.`,
    messageAr: `حجز جديد باسم ${args.guestName} — الوحدة ${args.unitNumber}، الوصول ${args.checkIn}.`,
    actionUrl: '/bookings',
    audience: 'company',
    ...args.scope,
  };
}

export function bookingCheckoutNotification(args: {
  guestName: string;
  unitNumber: string;
  checkOut: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'booking_checkout',
    title: 'Upcoming checkout',
    titleAr: 'مغادرة قريبة',
    message: `Checkout for ${args.guestName} — unit ${args.unitNumber} on ${args.checkOut}.`,
    messageAr: `مغادرة الضيف ${args.guestName} — الوحدة ${args.unitNumber} بتاريخ ${args.checkOut}.`,
    actionUrl: '/bookings',
    audience: 'company',
    ...args.scope,
  };
}

export function taskCreatedNotification(args: {
  title: string;
  unitNumber?: string;
  /** Task type — preselects the workspace's type filter on the deep link. */
  taskType?: TaskType;
  scope: CompanyScope;
}): CreateNotificationInput {
  const where = args.unitNumber ? ` — الوحدة ${args.unitNumber}` : '';
  return {
    type: 'task_created',
    title: 'New task',
    titleAr: 'مهمة جديدة',
    message: `New task created: ${args.title}.`,
    messageAr: `تم إنشاء مهمة جديدة: ${args.title}${where}.`,
    actionUrl: taskDashboardUrl(args.taskType),
    audience: 'company',
    ...args.scope,
  };
}

export function taskAssignedNotification(args: {
  title: string;
  assigneeId: string;
  /** Task type — preselects the workspace's type filter on the deep link. */
  taskType?: TaskType;
}): CreateNotificationInput {
  return {
    type: 'task_assigned',
    title: 'Task assigned to you',
    titleAr: 'تم إسناد مهمة إليك',
    message: `You have been assigned: ${args.title}.`,
    messageAr: `تم إسناد المهمة إليك: ${args.title}.`,
    actionUrl: taskDashboardUrl(args.taskType),
    // Personally addressed: the assignee, and nobody else. Also the form that
    // sends a device push.
    audience: 'user',
    userId: args.assigneeId,
  };
}

export function taskCompletedNotification(args: {
  title: string;
  /** Task type — preselects the workspace's type filter on the deep link. */
  taskType?: TaskType;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'task_completed',
    title: 'Task completed',
    titleAr: 'اكتملت المهمة',
    message: `Task completed: ${args.title}.`,
    messageAr: `تم إنجاز المهمة: ${args.title}.`,
    actionUrl: taskDashboardUrl(args.taskType),
    audience: 'company',
    ...args.scope,
  };
}

export function maintenanceUrgentNotification(args: {
  title: string;
  unitNumber?: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  const where = args.unitNumber ? ` — الوحدة ${args.unitNumber}` : '';
  return {
    type: 'maintenance_urgent',
    title: 'Urgent maintenance',
    titleAr: 'صيانة عاجلة',
    message: `Urgent maintenance required: ${args.title}.`,
    messageAr: `صيانة عاجلة مطلوبة: ${args.title}${where}.`,
    // Urgent maintenance opens the task workspace filtered to صيانة.
    actionUrl: taskDashboardUrl('maintenance'),
    audience: 'company',
    ...args.scope,
  };
}

export function lockLowBatteryNotification(args: {
  lockName: string;
  battery: number;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'lock_low_battery',
    title: 'Lock battery low',
    titleAr: 'بطارية القفل منخفضة',
    message: `Lock "${args.lockName}" battery is low (${args.battery}%).`,
    messageAr: `بطارية القفل "${args.lockName}" منخفضة (${args.battery}%). يُنصح بالاستبدال.`,
    actionUrl: '/locks',
    audience: 'company',
    ...args.scope,
  };
}

export function paymentLinkSentNotification(args: {
  guestName: string;
  amount: string;
  channels: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'message_sent',
    title: 'Payment link sent',
    titleAr: 'تم إرسال رابط الدفع',
    message: `Payment link (${args.amount}) sent to ${args.guestName} (${args.channels}).`,
    messageAr: `تم إرسال رابط دفع بمبلغ ${args.amount} إلى ${args.guestName} عبر (${args.channels}).`,
    actionUrl: '/financial',
    audience: 'company',
    ...args.scope,
  };
}

export function paymentPaidNotification(args: {
  guestName: string;
  amount: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'financial_report',
    title: 'Payment received',
    titleAr: 'تم استلام دفعة',
    message: `Payment received from ${args.guestName}: ${args.amount}.`,
    messageAr: `تم استلام دفعة من ${args.guestName} بمبلغ ${args.amount}.`,
    actionUrl: '/financial',
    audience: 'company',
    ...args.scope,
  };
}

export function paymentFailedNotification(args: {
  guestName: string;
  amount: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'payment_failed',
    title: 'Payment failed',
    titleAr: 'فشلت عملية دفع',
    message: `A payment attempt by ${args.guestName} (${args.amount}) failed.`,
    messageAr: `فشلت محاولة دفع من ${args.guestName} بمبلغ ${args.amount}. قد يحتاج الضيف رابطاً جديداً.`,
    actionUrl: '/payment-logs',
    audience: 'company',
    ...args.scope,
  };
}

/**
 * A guest paid a link we had already cancelled locally. Real money arrived, so
 * it is still recorded — but silently booking it as ordinary revenue hides a
 * decision someone has to make (refund the guest, or reinstate the booking).
 * Reachable in production: Tap cannot cancel a hosted `chg_` link, so a
 * cancelled booking's checkout URL stays payable at the gateway.
 */
export function paymentAfterCancelNotification(args: {
  guestName: string;
  amount: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'payment_after_cancel',
    title: 'Payment on a cancelled link',
    titleAr: '⚠️ دفعة على رابط ملغي',
    message: `${args.guestName} paid ${args.amount} on a link that was already cancelled. Refund or reinstate?`,
    messageAr: `دفع ${args.guestName} مبلغ ${args.amount} عبر رابط سبق إلغاؤه. المبلغ سُجّل — يلزم قرار: استرداد أم إعادة تفعيل الحجز.`,
    actionUrl: '/payment-logs',
    audience: 'company',
    ...args.scope,
  };
}

export function messageSentNotification(args: {
  guestName: string;
  channels: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'message_sent',
    title: 'Guest message sent',
    titleAr: 'تم إرسال رسالة الضيف',
    message: `Welcome message sent to ${args.guestName} (${args.channels}).`,
    messageAr: `تم إرسال رسالة الترحيب إلى ${args.guestName} عبر (${args.channels}).`,
    actionUrl: '/bookings',
    audience: 'company',
    ...args.scope,
  };
}

/** Alert fired when a booking arrives in real time from an external channel/API. */
export function channelBookingNewNotification(args: {
  guestName: string;
  unitNumber: string;
  platform: string;
  checkIn: string;
  scope: CompanyScope;
}): CreateNotificationInput {
  return {
    type: 'channel_booking_new',
    title: 'New channel booking',
    titleAr: 'حجز جديد من قناة',
    message: `New ${args.platform} booking for ${args.guestName} — unit ${args.unitNumber}, check-in ${args.checkIn}.`,
    messageAr: `حجز جديد عبر ${args.platform} باسم ${args.guestName} — الوحدة ${args.unitNumber}، الوصول ${args.checkIn}.`,
    actionUrl: '/bookings',
    audience: 'company',
    ...args.scope,
  };
}

/**
 * Operator <-> executor-company partnership handshake (see CompanyPartnership
 * in the schema — required before an operator can create a cleaning/
 * maintenance task with that executor). These accept `audience` directly
 * (spread as `...NotificationAudience`) rather than a fixed `CompanyScope`,
 * because — unlike a booking/task event, which always belongs to one company —
 * a request/end event can go to either side, and callers already have the
 * correct variant in hand. IMPORTANT: an executor (cleaning/maintenance) session only
 * ever reads PERSONAL notifications (`notificationWhere()`'s `isExecutor`
 * branch is strictly `audience: 'user'` — company broadcasts never reach
 * them), so any notification addressed to the executor side MUST use
 * `audience: 'user'` with a specific supervisor's userId, never
 * `audience: 'company'` with the executor's companyId. Call sites loop over
 * that company's active supervisors and call the template once per user. The
 * operator side supports company broadcasts as usual.
 */

/** Sent to the executor company's supervisor(s) on a new partnership request. */
export function companyPartnershipRequestedNotification(
  args: { operatorCompanyName: string } & NotificationAudience,
): CreateNotificationInput {
  const { operatorCompanyName, ...audience } = args;
  return {
    type: 'company_partnership_requested',
    title: 'Partnership request',
    titleAr: 'طلب شراكة',
    message: `${operatorCompanyName} sent a partnership request. Review and respond.`,
    messageAr: `تلقيتم طلب شراكة من ${operatorCompanyName}. راجع الطلب وردّ عليه.`,
    actionUrl: '/company-partnerships',
    ...audience,
  } as CreateNotificationInput;
}

/** Sent to the operator company when the executor approves a partnership request. */
export function companyPartnershipApprovedNotification(
  args: { executorCompanyName: string } & NotificationAudience,
): CreateNotificationInput {
  const { executorCompanyName, ...audience } = args;
  return {
    type: 'company_partnership_approved',
    title: 'Partnership approved',
    titleAr: 'تمت الموافقة على الشراكة',
    message: `${executorCompanyName} approved your partnership request. You can now assign tasks to them.`,
    messageAr: `وافقت ${executorCompanyName} على طلب الشراكة. يمكنكم الآن إسناد المهام إليها.`,
    actionUrl: '/company-partnerships',
    ...audience,
  } as CreateNotificationInput;
}

/** Sent to the operator company when the executor declines a partnership request. */
export function companyPartnershipRejectedNotification(
  args: { executorCompanyName: string } & NotificationAudience,
): CreateNotificationInput {
  const { executorCompanyName, ...audience } = args;
  return {
    type: 'company_partnership_rejected',
    title: 'Partnership declined',
    titleAr: 'تم رفض طلب الشراكة',
    message: `${executorCompanyName} declined your partnership request.`,
    messageAr: `رفضت ${executorCompanyName} طلب الشراكة.`,
    actionUrl: '/company-partnerships',
    ...audience,
  } as CreateNotificationInput;
}

/** Sent to the other party when either side ends an active partnership. */
export function companyPartnershipEndedNotification(
  args: { counterpartName: string } & NotificationAudience,
): CreateNotificationInput {
  const { counterpartName, ...audience } = args;
  return {
    type: 'company_partnership_ended',
    title: 'Partnership ended',
    titleAr: 'تم إنهاء الشراكة',
    message: `The partnership with ${counterpartName} has ended.`,
    messageAr: `تم إنهاء الشراكة مع ${counterpartName}.`,
    actionUrl: '/company-partnerships',
    ...audience,
  } as CreateNotificationInput;
}

/** Sent to platform admins when a company places a Store order request. */
export function orderRequestedNotification(
  args: { requesterName: string; itemCount: number } & NotificationAudience,
): CreateNotificationInput {
  const { requesterName, itemCount, ...audience } = args;
  return {
    type: 'order_requested',
    title: 'New store order',
    titleAr: 'طلب متجر جديد',
    message: `${requesterName} placed an order with ${itemCount} item(s). Review and respond.`,
    messageAr: `أرسل ${requesterName} طلباً يتضمن ${itemCount} صنفاً. راجع الطلب وردّ عليه.`,
    actionUrl: '/store',
    ...audience,
  } as CreateNotificationInput;
}

const ORDER_STATUS_LABELS_AR: Record<string, string> = {
  confirmed: 'تم تأكيده',
  rejected: 'تم رفضه',
  fulfilled: 'تم تسليمه',
  cancelled: 'تم إلغاؤه',
};
const ORDER_STATUS_LABELS_EN: Record<string, string> = {
  confirmed: 'confirmed',
  rejected: 'rejected',
  fulfilled: 'fulfilled',
  cancelled: 'cancelled',
};

/** Sent to the requester when their Store order's status changes. */
export function orderStatusChangedNotification(
  args: { status: 'confirmed' | 'rejected' | 'fulfilled' | 'cancelled' } & NotificationAudience,
): CreateNotificationInput {
  const { status, ...audience } = args;
  return {
    type: 'order_status_changed',
    title: 'Order update',
    titleAr: 'تحديث حالة الطلب',
    message: `Your store order has been ${ORDER_STATUS_LABELS_EN[status]}.`,
    messageAr: `طلبك من المتجر ${ORDER_STATUS_LABELS_AR[status]}.`,
    actionUrl: '/store',
    ...audience,
  } as CreateNotificationInput;
}

/**
 * Alert fired by the Cancellation Processing Engine when a channel booking is
 * cancelled (removed from the feed / cancelled via API). Routed to operations
 * so they can adjust cleaning logistics.
 */
export function bookingCancelledNotification(args: {
  guestName: string;
  unitNumber: string;
  platform: string;
  checkIn: string;
  checkOut: string;
  tasksAffected: number;
  scope: CompanyScope;
}): CreateNotificationInput {
  const tasksAr =
    args.tasksAffected > 0
      ? ` تم إلغاء ${args.tasksAffected} مهمة تنظيف مرتبطة.`
      : '';
  return {
    type: 'booking_cancelled',
    title: 'Booking cancelled',
    titleAr: 'إلغاء حجز',
    message: `${args.platform} booking for ${args.guestName} (unit ${args.unitNumber}, ${args.checkIn}→${args.checkOut}) was cancelled. ${args.tasksAffected} cleaning task(s) affected.`,
    messageAr: `أُلغي حجز ${args.platform} باسم ${args.guestName} — الوحدة ${args.unitNumber} (${args.checkIn} إلى ${args.checkOut}).${tasksAr} تم تحرير التواريخ.`,
    actionUrl: '/bookings',
    audience: 'company',
    ...args.scope,
  };
}

// ---------------------------------------------------------------------------
// Channel connection requests (طلب المزامنة) — see lib/channel-manager/
// channex-channels.ts for why this is a request/fulfil flow rather than a
// self-serve toggle.
// ---------------------------------------------------------------------------

/**
 * Sent to the PLATFORM (admins) when an operating company asks for one of its
 * properties to be connected to an OTA. Platform audience on purpose: fulfilling
 * it needs the Channex account, which only admins hold.
 */
export function channelRequestSubmittedNotification(args: {
  companyName: string;
  propertyName: string;
  channelTitle: string;
  oauth: boolean;
}): CreateNotificationInput {
  return {
    type: 'channel_request_submitted',
    title: args.oauth ? 'Connection link requested' : 'Channel sync requested',
    titleAr: args.oauth ? 'طلب رابط ربط' : 'طلب مزامنة قناة',
    message: `${args.companyName} requested ${args.channelTitle} for ${args.propertyName}.`,
    messageAr: `طلبت ${args.companyName} ربط «${args.propertyName}» بمنصة ${args.channelTitle}.`,
    actionUrl: '/channels',
    audience: 'platform',
  };
}

/**
 * Sent to the REQUESTER once the authorization link exists — this is the reply
 * they've been waiting on, so it targets them personally (and pushes).
 */
export function channelRequestLinkReadyNotification(args: {
  userId: string;
  propertyName: string;
  channelTitle: string;
}): CreateNotificationInput {
  return {
    type: 'channel_request_link_ready',
    title: 'Connection link ready',
    titleAr: 'رابط الربط جاهز',
    message: `Open the ${args.channelTitle} link to authorize ${args.propertyName}. It expires in 2 hours.`,
    messageAr: `افتح رابط ربط ${args.channelTitle} للموافقة على «${args.propertyName}» — ينتهي خلال ساعتين.`,
    actionUrl: '/properties',
    audience: 'user',
    userId: args.userId,
  };
}

/** Sent to the requester when the channel is live in Channex. */
export function channelRequestConnectedNotification(args: {
  userId: string;
  propertyName: string;
  channelTitle: string;
}): CreateNotificationInput {
  return {
    type: 'channel_request_connected',
    title: 'Channel connected',
    titleAr: 'تم ربط القناة',
    message: `${args.propertyName} is now live on ${args.channelTitle}. Availability and rates sync automatically.`,
    messageAr: `أصبح «${args.propertyName}» متصلاً بمنصة ${args.channelTitle} — التوفر والأسعار تتزامن تلقائياً.`,
    actionUrl: '/properties',
    audience: 'user',
    userId: args.userId,
  };
}

/** Sent to the requester when an admin declines, carrying the stated reason. */
export function channelRequestRejectedNotification(args: {
  userId: string;
  propertyName: string;
  channelTitle: string;
  reason: string;
}): CreateNotificationInput {
  return {
    type: 'channel_request_rejected',
    title: 'Connection request declined',
    titleAr: 'رُفض طلب الربط',
    message: `The ${args.channelTitle} request for ${args.propertyName} was declined: ${args.reason}`,
    messageAr: `رُفض طلب ربط «${args.propertyName}» بمنصة ${args.channelTitle}: ${args.reason}`,
    actionUrl: '/properties',
    audience: 'user',
    userId: args.userId,
  };
}
