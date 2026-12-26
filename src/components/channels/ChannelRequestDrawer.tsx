'use client';

// VIORA — the admin's review panel for one channel connection request.
//
// Rebuilt 2026-08-23 around a manual fulfilment: VIORA no longer creates or
// activates channels through the Channex API. The one-button pipeline it used
// to run ("تنفيذ الطلب الآن") is gone, and so is auto-minting Airbnb links —
// every OTA needs mapping decisions and extranet steps only a human on the
// Channex console can see.
//
// LAYOUT. The drawer is ONE scrolling column built as a vertical stepper: a
// numbered rail down the side, each step's controls beside it, and nothing else
// competing for attention. The first cut of this screen was a stack of six
// identically-bordered cards split across a scroll area and a tall sticky
// footer — every block looked equally important, the three steps read as
// unrelated panels, and the footer ate a third of the height for a reject box.
// Here the rail carries the order, a done step turns green, and a step that
// cannot run yet is dimmed rather than rendered as a dead grey button.
//
// The steps are the job an admin actually does, in order:
//   1. جهّز العقار — create it in Channex («ربط») and push its room types, rate
//      plans and 500 days of ARI («مزامنة كاملة») so there is something to map
//      the OTA onto. These two buttons live here, on the request that asked for
//      them, and nowhere else.
//   2. نفّذ الربط على Channex — «فتح OTA» deep-links straight at this property's
//      channels page, with the client's identifiers right above it, copyable.
//      For an OAuth platform the admin mints the connection link there and
//      pastes it back so the client can approve it from their own account.
//   3. التأكيد — «تحقق الآن» asks Channex whether the channel exists yet and
//      flips the request to «متصل» when it does. The cron sweep does the same
//      thing on its own every few minutes, so this button is impatience, not a
//      requirement. «تعليم كمتصل» stays as the override for what detection
//      can't see, folded away until asked for.

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Loader2,
  Copy,
  Check,
  ExternalLink,
  Ban,
  Link2,
  RefreshCcwDot,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Send,
  ChevronDown,
} from 'lucide-react';
import { modalTitleCls, cardTitleCls, metaCls, labelCls, badgeCls } from '@/components/ui/typography';
import { channexInputCls } from './ChannexParamFields';
import { channexTitleAr } from './channex-ar';
import { platformBrand } from './platform-brand';
import { requestStatusMeta } from './request-status';
import { confirmDialog } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';
import { useFormat } from '@/lib/time/useFormat';
import type { ChannelAdapter, ChannelConnectionRequest } from '@/types';

type Action = 'check' | 'set_link' | 'mark_connected' | 'reject';
/** Property-level jobs, which hit a different endpoint than the request actions. */
type PropertyJob = 'connect' | 'full_sync';

const GOLD = '#C49A6C';

export default function ChannelRequestDrawer({
  request,
  dashboardUrl,
  onClose,
  onUpdated,
  onPropertyProvisioned,
}: {
  request: ChannelConnectionRequest;
  /** Channex console origin, for the "open in Channex" deep link. */
  dashboardUrl: string;
  onClose: () => void;
  onUpdated: (next: ChannelConnectionRequest) => void;
  /**
   * Called after «ربط» creates the Channex property. Provisioning is a PROPERTY
   * fact, not a request fact: every other request on the same property now has a
   * `channexPropertyId` too, and would otherwise keep claiming «غير مُنشأ» until
   * the page is reloaded by hand.
   */
  onPropertyProvisioned?: () => void;
}) {
  const fmt = useFormat();
  const [busy, setBusy] = useState<Action | PropertyJob | ''>('');
  const [reason, setReason] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [manualChannelId, setManualChannelId] = useState('');
  const [showManualId, setShowManualId] = useState(false);
  const [manualLink, setManualLink] = useState(request.authUrl ?? '');
  const [copied, setCopied] = useState('');
  // Full-sync's two Channex task ids, kept structured: they are what a run gets
  // matched against in Channex's own logs.
  const [syncResult, setSyncResult] = useState<
    { unitCount: number; availabilityTaskId: string; ratesTaskId: string } | null
  >(null);
  // The stored settings are keyed by Channex's raw field names (`hotel_id`,
  // `min_stay_type`). Showing those to an admin is reading a database, not a
  // request — so fetch the adapter and label each value the way the operator
  // saw it when they filled the form.
  const [adapter, setAdapter] = useState<ChannelAdapter | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/channel-manager/channex/adapters', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const list: ChannelAdapter[] = json?.data?.adapters ?? [];
        setAdapter(list.find((a) => a.code === request.channelCode) ?? null);
      })
      .catch(() => {
        // Falls back to the raw keys — worse, but never blank.
      });
    return () => {
      cancelled = true;
    };
  }, [request.channelCode]);

  /** The operator-facing label for a settings key, or the key itself. */
  function settingLabel(key: string): string {
    const title = adapter?.params.find((p) => p.key === key)?.title;
    return title ? channexTitleAr(title) : key;
  }

  /** Booleans read as `true`/`false` in storage; show them as words. */
  function settingValue(key: string): string {
    const raw = request.settings[key];
    const type = adapter?.params.find((p) => p.key === key)?.type;
    if (type === 'boolean') return raw === 'true' ? 'نعم' : 'لا';
    return raw;
  }

  const meta = requestStatusMeta(request.status);
  const brand = platformBrand(request.channelCode, request.channelTitle);
  const settled = !meta.open;
  const propertyReady = Boolean(request.channexPropertyId);
  const connected = request.status === 'connected';
  const linkSent = Boolean(request.authUrl);

  async function run(action: Action, body: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      const res = await fetch(
        `/api/channel-manager/channex/connection-requests/${request.id}`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, ...body }),
        },
      );
      const json = await res.json();

      const next = json?.data?.request as ChannelConnectionRequest | undefined;
      if (!next) {
        toast.error(
          json?.error === 'request_not_actionable'
            ? 'لم يعد هذا الطلب قابلاً للتنفيذ.'
            : json?.error === 'reason_required'
              ? 'اكتب سبب الرفض أولاً.'
              : json?.error === 'channex_unreachable' || json?.error === 'channex_not_configured'
                ? 'تعذّر الوصول إلى Channex — حاول بعد قليل.'
                : 'تعذّر تنفيذ الإجراء.',
        );
        return;
      }
      onUpdated(next);

      if (action === 'check') {
        if (next.status === 'connected') toast.success('القناة موجودة على Channex — تم تحويل الطلب إلى متصل');
        else if (next.channexChannelId) toast.info('القناة أُنشئت على Channex لكنها غير مفعّلة بعد');
        else toast.info('لم تظهر القناة على Channex بعد');
        return;
      }
      if (next.status === 'connected') toast.success('تم تعليم الطلب كمتصل وإبلاغ العميل');
      else if (next.status === 'link_sent') toast.success('أُرسل رابط الربط للعميل');
      else if (next.status === 'rejected') toast.success('تم رفض الطلب وإبلاغ العميل');
    } catch {
      toast.error('تعذّر الاتصال بالخادم.');
    } finally {
      setBusy('');
    }
  }

  /** Re-read the request after a property-level job changed what it reports. */
  async function reloadRequest() {
    try {
      const res = await fetch(
        `/api/channel-manager/channex/connection-requests/${request.id}`,
        { credentials: 'same-origin', cache: 'no-store' },
      );
      const json = await res.json();
      const next = json?.data?.request as ChannelConnectionRequest | undefined;
      if (next) onUpdated(next);
    } catch {
      // The drawer keeps showing the pre-job state; «تحديث» on the page fixes it.
    }
  }

  /** Step 1a — create this property in Channex so a channel can attach to it. */
  async function connectProperty() {
    setBusy('connect');
    try {
      const res = await fetch('/api/channel-manager/channex/properties', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: request.propertyId }),
      });
      const json = await res.json();
      if (json?.ok) {
        // Our own sentence, not the server's: a message spliced in from an API
        // response is a string the AR→EN dictionary has never seen.
        toast.success('تم إنشاء العقار في Channex');
        await reloadRequest();
        onPropertyProvisioned?.();
      } else {
        toast.error('تعذّر إنشاء العقار في Channex', { value: json?.error });
      }
    } catch {
      toast.error('تعذّر الاتصال بالخادم.');
    } finally {
      setBusy('');
    }
  }

  /** Step 1b — room types, rate plans and 500 days of ARI, in two Channex calls. */
  async function runFullSync() {
    const confirmed = await confirmDialog({
      title: 'مزامنة كاملة مع Channex؟',
      message:
        'سيتم إرسال إتاحة وأسعار ٥٠٠ يوم لكل وحدات هذا العقار دفعة واحدة. يُنصح بعدم تكرارها أكثر من مرة كل ٢٤ ساعة.',
      confirmLabel: 'تشغيل المزامنة',
    });
    if (!confirmed) return;
    setBusy('full_sync');
    setSyncResult(null);
    try {
      const res = await fetch('/api/channel-manager/channex/full-sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: request.propertyId }),
      });
      const json = await res.json();
      const data = json?.data;
      // `data.ok` is the run's own verdict. A sync that mapped no unit answers
      // 200 with two ok:true halves and NO task ids — calling that a success
      // would send the admin to Channex to map rate plans that don't exist.
      if (json?.ok && data?.ok && data?.availability?.taskId && data?.restrictions?.taskId) {
        setSyncResult({
          unitCount: data.unitCount,
          availabilityTaskId: data.availability.taskId,
          ratesTaskId: data.restrictions.taskId,
        });
        toast.success('تمت المزامنة الكاملة');
      } else {
        const detail =
          data?.error || data?.availability?.error || data?.restrictions?.error || json?.error;
        // The Channex detail rides in `value`, outside the sentence — see the
        // ToastOptions doc: an interpolated sentence matches no dictionary key.
        toast.error('فشلت المزامنة الكاملة', { value: detail });
      }
    } catch {
      toast.error('فشلت المزامنة الكاملة: تعذّر الاتصال بالخادم');
    } finally {
      setBusy('');
    }
  }

  function copy(text: string, key: string) {
    void navigator.clipboard?.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(''), 1500);
  }

  const settingKeys = Object.keys(request.settings);

  // Drawers only mount on user interaction, so document always exists here;
  // the guard keeps any future SSR render from crashing.
  if (typeof document === 'undefined') return null;

  return createPortal(
    // Portaled to <body>, like CreateModalShell. The page root carries
    // `animate-fade-in`, which opens its own stacking context and trapped this
    // fixed overlay UNDERNEATH the sidebar — in RTL the sidebar sits on the same
    // side the drawer opens on, so half the action column was unclickable no
    // matter how high z-[100] went.
    <div
      className="fixed inset-0 z-[100] flex justify-start bg-[#2B2B2B]/40 backdrop-blur-[2px]"
      onClick={onClose}
      role="presentation"
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col overflow-hidden bg-background shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        aria-label="تفاصيل طلب الربط"
      >
        {/* Header — identity, state, and nothing else. */}
        <header className="border-b border-viora-line bg-viora-ivory/60 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white shadow-sm"
                style={{ backgroundColor: brand.color }}
              >
                {brand.initial}
              </span>
              <div className="min-w-0">
                <h2 className={`truncate ${modalTitleCls} text-foreground`}>
                  {request.channelTitle}
                </h2>
                <p className={`truncate ${metaCls}`}>
                  {request.propertyName} · {request.companyName ?? 'بدون شركة'}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="إغلاق"
              className="-me-1 shrink-0 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${badgeCls} ${meta.className}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClassName}`} />
              {meta.labelAr}
            </span>
            <span className={metaCls}>
              {request.requesterName ?? '—'} · {fmt.relative(request.createdAt)} ·{' '}
              {fmt.number(request.unitCount ?? 0)} وحدة
            </span>
          </div>
          <p className={`mt-2 ${metaCls} leading-relaxed`}>{meta.adminHintAr}</p>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {request.error && (
            <div className="mb-5 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-destructive" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-destructive">رسالة Channex</p>
                <p className="mt-0.5 break-all font-mono text-xs text-destructive" dir="ltr">
                  {request.error}
                </p>
              </div>
            </div>
          )}

          {/* The stepper. The rail carries the order, so no step needs a border
              to be told apart from the one above it. */}
          <ol className="space-y-0">
            {/* ---- Step 1 — the property layer -------------------------------- */}
            <Step n={1} title="العقار على Channex" done={propertyReady}>
              {propertyReady ? (
                <>
                  <CodeRow
                    value={request.channexPropertyId!}
                    id="propertyId"
                    title="نسخ معرّف العقار" copied={copied} onCopy={copy} />
                  <p className={`${metaCls} leading-relaxed`}>
                    شغّل المزامنة الكاملة قبل الربط — تُنشئ أنواع الغرف وخطط الأسعار التي ستربط
                    المنصة عليها.
                  </p>
                  <ActionButton
                    tone="outline"
                    onClick={runFullSync}
                    disabled={busy !== ''}
                    loading={busy === 'full_sync'}
                    icon={RefreshCcwDot}
                  >
                    مزامنة كاملة
                  </ActionButton>
                </>
              ) : (
                <>
                  <p className={`${metaCls} leading-relaxed`}>
                    أنشئ العقار في Channex أولاً — لا يمكن ربط أي منصة قبل وجوده.
                  </p>
                  <ActionButton
                    tone="primary"
                    onClick={connectProperty}
                    disabled={busy !== ''}
                    loading={busy === 'connect'}
                    icon={Link2}
                  >
                    ربط
                  </ActionButton>
                </>
              )}

              {syncResult && (
                <div className="overflow-hidden rounded-xl border border-success/25 bg-success-soft/40">
                  <p className="flex items-center gap-1.5 border-b border-success/20 px-3 py-2 text-xs font-semibold text-success">
                    <CheckCircle2 size={14} className="shrink-0" />
                    تمت المزامنة الكاملة — {fmt.number(syncResult.unitCount)} وحدة
                  </p>
                  <div className="space-y-1.5 p-2.5">
                    {[
                      { label: 'الإتاحة', id: syncResult.availabilityTaskId },
                      { label: 'الأسعار', id: syncResult.ratesTaskId },
                    ].map((row) => (
                      <div key={row.label} className="flex items-center gap-2">
                        <span className="w-11 shrink-0 text-xs font-medium text-foreground">
                          {row.label}
                        </span>
                        <div className="min-w-0 flex-1">
                          <CodeRow value={row.id} id={row.id} title="نسخ المعرّف" copied={copied} onCopy={copy} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Step>

            {/* ---- Step 2 — the connection itself, on Channex ------------------ */}
            <Step
              n={2}
              title="نفّذ الربط على Channex"
              done={connected || (request.oauth && linkSent)}
              /* Dimmed rather than rendered as a dead grey button: the reason it
                 can't run is stated once, in the step it belongs to. */
              blocked={!propertyReady}
              blockedNote="أكمل الخطوة الأولى أولاً."
            >
              {settingKeys.length > 0 ? (
                <div className="space-y-2 rounded-xl bg-viora-ivory/70 p-3">
                  <p className={labelCls}>بيانات العميل — انسخها إلى Channex</p>
                  {settingKeys.map((key) => (
                    <div key={key} className="space-y-1">
                      <span className={metaCls}>{settingLabel(key)}</span>
                      {request.maskedKeys.includes(key) ? (
                        <code
                          dir="ltr"
                          className="block truncate rounded-lg bg-secondary px-2.5 py-1.5 text-start font-mono text-xs text-muted-foreground"
                        >
                          {settingValue(key)}
                        </code>
                      ) : (
                        <CodeRow value={settingValue(key)} id={key} title="نسخ" copied={copied} onCopy={copy} />
                      )}
                    </div>
                  ))}
                  {request.maskedKeys.length > 0 && (
                    <p className={metaCls}>
                      القيم السرية مشفّرة في قاعدة البيانات وتُفكّ فقط لحظة النداء على Channex.
                    </p>
                  )}
                </div>
              ) : (
                <p className={`${metaCls} leading-relaxed`}>
                  منصة تعمل بموافقة OAuth — لا توجد بيانات أدخلها العميل، الربط يتم برابط الموافقة.
                </p>
              )}

              <a
                href={
                  propertyReady
                    ? `${dashboardUrl}/properties/${request.channexPropertyId}/channels`
                    : dashboardUrl
                }
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  // Without a Channex property the deep link has nowhere to land,
                  // and the console would answer with a 404 rather than a hint.
                  if (!propertyReady) {
                    e.preventDefault();
                    toast.error('أنشئ العقار على Channex أولاً (الخطوة ١).');
                  }
                }}
                className="lux-btn w-full !py-2.5"
              >
                <ExternalLink size={15} />
                فتح OTA على Channex
              </a>

              {request.oauth && (
                <div className="space-y-1.5">
                  <label htmlFor="manual-link" className={`block ${labelCls} text-foreground`}>
                    رابط الربط من Channex
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="manual-link"
                      dir="ltr"
                      value={manualLink}
                      onChange={(e) => setManualLink(e.target.value)}
                      placeholder="https://…"
                      className={`${channexInputCls} text-start`}
                    />
                    <button
                      type="button"
                      disabled={!manualLink.trim() || busy !== ''}
                      onClick={() => run('set_link', { authUrl: manualLink.trim() })}
                      className="flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-colors disabled:opacity-40"
                      style={{ borderColor: GOLD, color: '#8a6a42' }}
                    >
                      {busy === 'set_link' ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Send size={15} />
                      )}
                      أرسل
                    </button>
                  </div>
                  {linkSent && (
                    <p className="flex items-center gap-1.5 text-xs text-success">
                      <CheckCircle2 size={13} className="shrink-0" />
                      الرابط عند العميل الآن.
                    </p>
                  )}
                </div>
              )}

              {!request.oauth && (
                <p className="rounded-xl bg-warning-soft px-3.5 py-2.5 text-xs leading-relaxed text-warning-foreground">
                  تأكّد أن العميل فعّل Channex كمزوّد ربط في لوحة تحكمه على المنصة — هذه الخطوة تتم
                  على المنصة نفسها ولا يمكن تنفيذها من هنا.
                </p>
              )}
            </Step>

            {/* ---- Step 3 — confirmation, by detection or by hand -------------- */}
            <Step
              n={3}
              title="تأكيد الاتصال"
              done={connected}
              last
              blocked={!propertyReady}
              blockedNote="أكمل الخطوة الأولى أولاً."
            >
              <p className={`${metaCls} leading-relaxed`}>
                يتحوّل الطلب إلى «مزامنة نشطة» تلقائياً فور ظهور القناة مفعّلة على Channex — أو
                تحقّق الآن بدل الانتظار.
              </p>

              {request.channexChannelId && (
                <CodeRow
                  value={request.channexChannelId}
                  id="channelId"
                  title="نسخ معرّف القناة" copied={copied} onCopy={copy} />
              )}

              <ActionButton
                tone="outline"
                onClick={() => run('check')}
                disabled={busy !== '' || !propertyReady}
                loading={busy === 'check'}
                icon={RefreshCw}
              >
                تحقّق الآن
              </ActionButton>

              {/* The override, folded away: it exists for the case detection
                  can't see, and putting it on the surface invites using it
                  instead of actually finishing the connection. */}
              <button
                type="button"
                onClick={() => setShowManualId((v) => !v)}
                className={`flex items-center gap-1 ${metaCls} transition-colors hover:text-foreground`}
              >
                <ChevronDown
                  size={13}
                  className={`transition-transform ${showManualId ? 'rotate-180' : ''}`}
                />
                أو ألصق معرّف القناة يدوياً
              </button>
              {showManualId && (
                <div className="flex items-center gap-2">
                  <input
                    id="manual-channel-id"
                    dir="ltr"
                    value={manualChannelId}
                    onChange={(e) => setManualChannelId(e.target.value)}
                    placeholder="channel uuid"
                    aria-label="معرّف القناة على Channex"
                    className={`${channexInputCls} text-start`}
                  />
                  <button
                    type="button"
                    disabled={!manualChannelId.trim() || busy !== ''}
                    onClick={() => run('mark_connected', { channexChannelId: manualChannelId.trim() })}
                    className="h-[42px] shrink-0 rounded-xl border border-viora-line px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary disabled:opacity-40"
                  >
                    تعليم كمتصل
                  </button>
                </div>
              )}
            </Step>
          </ol>

          {settled && request.adminNote && (
            <div className="mt-2 rounded-xl border border-viora-line bg-viora-ivory/60 p-4">
              <p className={`${labelCls} text-foreground`}>ملاحظة الإدارة</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {request.adminNote}
              </p>
            </div>
          )}
        </div>

        {/* Reject — a quiet footer that only becomes a form when asked. The
            tall always-open reject box this replaced took a third of the drawer
            for the least-used action on the screen. */}
        {!settled && (
          <footer className="border-t border-viora-line bg-viora-ivory/60 px-5 py-3">
            {showReject ? (
              <div className="space-y-2">
                <label htmlFor="reject-reason" className={`block ${labelCls} text-foreground`}>
                  سبب الرفض (يصل للعميل)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="reject-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="مثال: معرّف الفندق غير صالح"
                    className={channexInputCls}
                  />
                  <button
                    type="button"
                    disabled={!reason.trim() || busy !== ''}
                    onClick={() => run('reject', { adminNote: reason.trim() })}
                    className="flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-destructive px-3.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy === 'reject' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Ban size={15} />
                    )}
                    رفض
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReject(false)}
                    className="h-[42px] shrink-0 rounded-xl px-2.5 text-sm text-muted-foreground transition-colors hover:bg-secondary"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowReject(true)}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
              >
                <Ban size={15} />
                رفض الطلب
              </button>
            )}
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}

/** One copyable identifier row — the drawer's only code style. */
function CodeRow({
  value,
  id,
  title,
  copied,
  onCopy,
}: {
  value: string;
  id: string;
  title: string;
  copied: string;
  onCopy: (text: string, key: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <code
        dir="ltr"
        className="min-w-0 flex-1 select-all truncate rounded-lg bg-secondary px-2.5 py-1.5 text-start font-mono text-xs text-foreground"
      >
        {value}
      </code>
      <button
        type="button"
        onClick={() => onCopy(value, id)}
        className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        title={title}
      >
        {copied === id ? <Check size={14} className="text-success" /> : <Copy size={14} />}
      </button>
    </div>
  );
}

/**
 * One rung of the stepper: the numbered rail on the side, the content beside it.
 *
 * `done` turns the marker green and the rail above it gold-to-green, so progress
 * is legible at a glance instead of having to read three headings. `blocked`
 * dims the whole rung and disables its controls — the reason is stated once,
 * here, rather than by handing the admin a grey button and letting them guess.
 */
function Step({
  n,
  title,
  done,
  last,
  blocked,
  blockedNote,
  children,
}: {
  n: number;
  title: string;
  done?: boolean;
  last?: boolean;
  blocked?: boolean;
  blockedNote?: string;
  children: ReactNode;
}) {
  const fmt = useFormat();
  return (
    <li className="flex gap-3.5">
      {/* Rail */}
      <div className="flex flex-col items-center">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
            done
              ? 'bg-success text-white'
              : blocked
                ? 'border border-viora-line bg-secondary text-muted-foreground'
                : 'text-white'
          }`}
          style={done || blocked ? undefined : { backgroundColor: GOLD }}
        >
          {done ? <Check size={14} strokeWidth={3} /> : fmt.number(n)}
        </span>
        {!last && <span className="my-1 w-px flex-1 bg-viora-line" />}
      </div>

      {/* Content */}
      <div className={`min-w-0 flex-1 ${last ? 'pb-1' : 'pb-6'}`}>
        <h3 className={`${cardTitleCls} leading-7 text-foreground`}>{title}</h3>
        {blocked && blockedNote && <p className={`mt-0.5 ${metaCls}`}>{blockedNote}</p>}
        <div
          className={`mt-2.5 space-y-2.5 ${blocked ? 'pointer-events-none select-none opacity-45' : ''}`}
          aria-hidden={blocked}
        >
          {children}
        </div>
      </div>
    </li>
  );
}

/** Full-width step action — one height, one radius, one loading treatment. */
function ActionButton({
  tone,
  onClick,
  disabled,
  loading,
  icon: Icon,
  children,
}: {
  tone: 'primary' | 'outline';
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon: typeof Link2;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={
        tone === 'primary'
          ? 'lux-btn w-full !py-2.5 disabled:opacity-50'
          : 'flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-[#C49A6C]/10 disabled:opacity-50'
      }
      style={tone === 'outline' ? { borderColor: GOLD, color: '#8a6a42' } : undefined}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : <Icon size={15} />}
      {children}
    </button>
  );
}
