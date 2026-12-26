// VIORA — one vocabulary for a channel connection request's state.
//
// The same status drives three surfaces: the property card's button, the admin
// console's list pill, and the review drawer's header. Keeping the label, tone
// and "what happens next" text here is what stops those three from telling the
// operator three different stories about the same request.
//
// The admin-facing hints describe a MANUAL fulfilment (changed 2026-08-23):
// VIORA no longer creates or activates channels itself, so «تنفيذ الطلب الآن»
// is not something anyone can press any more — see ChannelRequestDrawer.
//
// Colour note: only tokens actually registered in globals.css are used here
// (`success` / `warning` / `destructive` / `viora-*` / `secondary`). The older
// channels page reached for `bg-danger-soft` / `text-info`, which have no
// `--color-danger` or `--color-info` behind them and silently render as
// nothing — don't reintroduce them.

import type { ChannelRequestStatus } from '@/types';

export interface RequestStatusMeta {
  labelAr: string;
  /** Badge classes. */
  className: string;
  dotClassName: string;
  /**
   * What happens next, addressed to the OPERATOR — the property card and the
   * operator's own notifications.
   */
  hintAr: string;
  /**
   * The same state addressed to the ADMIN, in the /channels drawer. Separate on
   * purpose: «الإدارة تجهّز الرابط» is information for the client and an
   * instruction-shaped nonsense for the person who has to do the preparing.
   */
  adminHintAr: string;
  /** True while somebody still has something to do about it. */
  open: boolean;
}

const GOLD_CHIP = 'bg-viora-gold-soft/40 text-[#8a6a42] border-viora-gold/40';
const WARN_CHIP = 'bg-warning-soft text-warning-foreground border-warning/40';
const OK_CHIP = 'bg-success-soft text-success-foreground border-success/40';
const BAD_CHIP = 'bg-destructive/10 text-destructive border-destructive/30';
const MUTED_CHIP = 'bg-secondary text-muted-foreground border-border';

const META: Record<ChannelRequestStatus, RequestStatusMeta> = {
  pending: {
    labelAr: 'قيد المراجعة',
    className: WARN_CHIP,
    dotClassName: 'bg-warning',
    hintAr: 'وصل الطلب للإدارة — سيتم تنفيذ الربط مع المنصة.',
    adminHintAr: 'جهّز العقار ثم أضف القناة على Channex ببيانات العميل — يتحوّل الطلب لمتصل تلقائياً فور ظهورها.',
    open: true,
  },
  awaiting_link: {
    labelAr: 'بانتظار رابط الربط',
    className: WARN_CHIP,
    dotClassName: 'bg-warning',
    hintAr: 'هذه المنصة تحتاج موافقتك من حسابك عليها — الإدارة تجهّز رابط الربط.',
    adminHintAr: 'منصة تعمل بـ OAuth — أنشئ رابط الربط على Channex والصقه هنا ليوافق العميل من حسابه.',
    open: true,
  },
  link_sent: {
    labelAr: 'الرابط جاهز',
    className: GOLD_CHIP,
    dotClassName: 'bg-viora-gold',
    hintAr: 'افتح رابط الربط ووافق من حسابك على المنصة لإتمام الاتصال.',
    adminHintAr: 'الرابط عند العميل — يتحوّل الطلب لمتصل تلقائياً بعد موافقته وظهور القناة على Channex.',
    open: true,
  },
  in_progress: {
    labelAr: 'جارٍ التنفيذ',
    className: GOLD_CHIP,
    dotClassName: 'bg-viora-gold',
    hintAr: 'أُنشئت القناة على المنصة — بانتظار تفعيلها لبدء المزامنة.',
    adminHintAr: 'القناة موجودة على Channex لكنها غير مفعّلة — فعّلها هناك ليكتمل الربط تلقائياً.',
    open: true,
  },
  connected: {
    labelAr: 'مزامنة نشطة',
    className: OK_CHIP,
    dotClassName: 'bg-success',
    hintAr: 'العقار متصل بالمنصة — التوفر والأسعار تتزامن تلقائياً.',
    adminHintAr: 'القناة نشطة على Channex ولا تحتاج أي إجراء.',
    open: false,
  },
  failed: {
    labelAr: 'تعذّر الربط',
    className: BAD_CHIP,
    dotClassName: 'bg-destructive',
    hintAr: 'تعذّر إتمام الربط — راجع السبب وأعد المحاولة.',
    adminHintAr: 'تعثّر الطلب — راجع الرسالة أدناه، أكمل الربط على Channex ثم تحقّق من الاتصال.',
    open: true,
  },
  rejected: {
    labelAr: 'مرفوض',
    className: BAD_CHIP,
    dotClassName: 'bg-destructive',
    hintAr: 'رُفض الطلب — راجع سبب الرفض ثم أرسل طلباً جديداً.',
    adminHintAr: 'رُفض الطلب وأُبلغ العميل بالسبب.',
    open: false,
  },
  cancelled: {
    labelAr: 'ملغي',
    className: MUTED_CHIP,
    dotClassName: 'bg-muted-foreground',
    hintAr: 'أُلغي الطلب قبل تنفيذه.',
    adminHintAr: 'سحب العميل الطلب قبل تنفيذه.',
    open: false,
  },
};

export function requestStatusMeta(status: ChannelRequestStatus): RequestStatusMeta {
  return META[status] ?? META.pending;
}

/** Statuses that still occupy a (property, platform) slot — mirrors the API. */
export const LIVE_REQUEST_STATUSES: ChannelRequestStatus[] = [
  'pending',
  'awaiting_link',
  'link_sent',
  'in_progress',
  'connected',
];
