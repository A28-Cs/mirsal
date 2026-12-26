'use client';

// LockDetailDrawer — the per-lock control panel, and the surface that
// follows the design reference most literally: its three stacked
// `.surface-card` sections are the reference's own page, in its own order —
// identity + connection + actions, then access codes as hoverable rows with
// mono PINs and validity ranges, then the activity log as a true timeline
// (circular nodes joined by a hairline, not a bare icon list).
//
// It is presented as a drawer rather than the reference's full page because
// this module manages a FLEET: a bottom sheet on mobile / side panel on
// desktop keeps the grid behind it, so an operator can move lock-to-lock
// without losing their place. Overlay sits at z-40, below the generate-code
// modal (z-[95]) that can open on top of it.
//
// All business logic is ported verbatim from the pre-redesign
// LockDetailModal: refresh, remote unlock, delete, inline externalId edit +
// missingExternalIdLive warning, access-code list + revoke, last-30
// activity. Two behavioral changes only: native confirm() became the styled
// ConfirmDialog (the redesign's "confirm sensitive operations" rule), and
// hand-rolled ar-SA date formatting became useFormat(), matching the app.
//
// Resolves the lock from the store by id every render (never held as a prop
// object) so the 12s store-wide poll — which replaces `smartLocks` wholesale
// — can't leave this showing a stale snapshot. If the lock disappears
// (deleted, or a stale id) the drawer closes itself.

import { useEffect, useState } from 'react';
import {
  X,
  LockOpen,
  RefreshCw,
  Trash2,
  KeyRound,
  History,
  Clock,
  Pencil,
  Check,
  AlertTriangle,
  Building2,
  Wifi,
  WifiOff,
  Lock,
  ShieldAlert,
  UserRound,
  BatteryFull,
  BatteryLow,
  Plus,
  Fingerprint,
} from 'lucide-react';
import { useAppStore } from '@/store';
import type { AccessCode, AccessCodeType, AccessCodeStatus, AccessEventType } from '@/types';
import GenerateCodeModal from './GenerateCodeModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useFormat } from '@/lib/time/useFormat';
import { metaCls } from '@/components/ui/typography';
import {
  lockButtonCls,
  lockButtonSecondaryCls,
  lockIconButtonCls,
  lockIconButtonDangerCls,
  lockRowCls,
  chipCls,
  chipMicroCls,
  chipToneCls,
  LockChipTone,
} from './lock-ui';

const codeTypeLabel: Record<AccessCodeType, string> = {
  guest: 'ضيف',
  cleaning: 'عامل نظافة',
  maintenance: 'فني صيانة',
  master: 'رمز رئيسي',
};

const codeStatusConfig: Record<AccessCodeStatus, { label: string; tone: LockChipTone }> = {
  active: { label: 'فعّال', tone: 'success' },
  scheduled: { label: 'مجدول', tone: 'warning' },
  expired: { label: 'منتهٍ', tone: 'neutral' },
  revoked: { label: 'ملغى', tone: 'danger' },
};

const eventConfig: Record<AccessEventType, { label: string; icon: React.ElementType; tone: LockChipTone }> = {
  unlock: { label: 'فتح', icon: LockOpen, tone: 'success' },
  lock: { label: 'إغلاق', icon: Lock, tone: 'neutral' },
  failed: { label: 'محاولة فاشلة', icon: ShieldAlert, tone: 'danger' },
  code_added: { label: 'إضافة رمز', icon: KeyRound, tone: 'success' },
  code_revoked: { label: 'إلغاء رمز', icon: Trash2, tone: 'warning' },
};

/** Section heading — the reference's `text-base font-semibold` + a gold
 *  `size-4` icon, the one heading style every card in this module uses. */
function SectionHeading({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 text-base font-semibold">
      <Icon className="size-4 text-primary" /> {children}
    </h3>
  );
}

export default function LockDetailDrawer({
  lockId,
  onClose,
  onFlash,
}: {
  lockId: string | null;
  onClose: () => void;
  onFlash: (msg: string) => void;
}) {
  const fmt = useFormat();
  const smartLocks = useAppStore((s) => s.smartLocks);
  const accessCodes = useAppStore((s) => s.accessCodes);
  const accessLogs = useAppStore((s) => s.accessLogs);
  const units = useAppStore((s) => s.units);
  const properties = useAppStore((s) => s.properties);
  const refreshSmartLock = useAppStore((s) => s.refreshSmartLock);
  const unlockSmartLock = useAppStore((s) => s.unlockSmartLock);
  const revokeAccessCode = useAppStore((s) => s.revokeAccessCode);
  const updateSmartLock = useAppStore((s) => s.updateSmartLock);
  const deleteSmartLock = useAppStore((s) => s.deleteSmartLock);
  const lockProviderLive = useAppStore((s) => s.lockProviderLive);

  const lock = lockId ? (smartLocks.find((l) => l.id === lockId) ?? null) : null;

  const [showCodeModal, setShowCodeModal] = useState(false);
  const [busy, setBusy] = useState<'refresh' | 'unlock' | 'delete' | null>(null);
  const [editingExternalId, setEditingExternalId] = useState(false);
  const [externalIdDraft, setExternalIdDraft] = useState('');
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AccessCode | null>(null);

  useEffect(() => {
    if (lockId && !lock) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockId, lock]);

  if (!lock) return null;

  // A lock added before TTLock was linked (or seeded as a demo) can end up
  // with no vendor lockId — in live mode that makes PIN generation and
  // remote unlock fail immediately (ttlock_missing_lockId) with no way to
  // fix it short of deleting and re-adding the lock. Let it be edited here.
  const missingExternalIdLive = lockProviderLive && !lock.externalId;
  const offline = lock.status === 'offline';
  const lowBattery = lock.status === 'low_battery' || lock.battery < 25;

  const saveExternalId = () => {
    const value = externalIdDraft.trim();
    updateSmartLock(lock.id, { externalId: value || undefined });
    setEditingExternalId(false);
    onFlash(value ? `تم ربط القفل بمعرّف TTLock ${value}` : 'تم مسح معرّف TTLock');
  };

  // The lock's identity, split the way the header renders it: a SHORT code
  // for the `.code-chip` slot (mono, tabular, dir=ltr — that treatment is for
  // machine values only) and the Arabic descriptive text for the meta line.
  // Putting `lock.name` in the chip renders Arabic in a Latin mono face at
  // reversed direction, which clipped mid-word ("…حدة").
  const unit = units.find((u) => u.id === lock.unitId);
  const property = unit ? properties.find((p) => p.id === unit.propertyId) : undefined;
  const unitLabel = unit?.unitNumber;
  // Property + the lock's own name. The unit number is deliberately NOT
  // repeated here — the code chip above already carries it, and spelling it
  // out again produced "فيورا جاردن — وحدة 202 · قفل الوحدة 202".
  const locationLabel = [property?.nameAr, lock.name].filter(Boolean).join(' · ');

  const codesForLock = accessCodes.filter((c) => c.lockId === lock.id);
  const logsForLock = accessLogs.filter((l) => l.lockId === lock.id).slice(0, 30);

  const handleDelete = async () => {
    setBusy('delete');
    const deleted = await deleteSmartLock(lock.id);
    setBusy(null);
    setConfirmDelete(false);
    if (deleted) {
      onFlash(`تم حذف القفل "${lock.name}" — الوحدة الآن متاحة لإضافة قفل جديد.`);
      onClose();
    } else {
      onFlash('تعذّر حذف القفل. حاول مرة أخرى.');
    }
  };

  const handleUnlock = async () => {
    setBusy('unlock');
    const ok = await unlockSmartLock(lock.id);
    setBusy(null);
    setConfirmUnlock(false);
    onFlash(ok ? `تم فتح "${lock.name}" (محاكاة)` : `تعذّر فتح "${lock.name}"`);
  };

  const handleRefresh = async () => {
    setBusy('refresh');
    await refreshSmartLock(lock.id);
    setBusy(null);
    onFlash(`تم تحديث حالة "${lock.name}"`);
  };

  const handleRevoke = () => {
    if (!revokeTarget) return;
    revokeAccessCode(revokeTarget.id);
    onFlash('تم إلغاء الرمز');
    setRevokeTarget(null);
  };

  return (
    <>
      <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-stretch sm:justify-end" onClick={onClose}>
        <div className="absolute inset-0 bg-black/50" />
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-background shadow-lifted sm:h-full sm:max-h-none sm:max-w-xl sm:rounded-none sm:border-s"
        >
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
            {/* ── Identity + connection + actions ─────────────────────── */}
            <header className="surface-card p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {unitLabel ? (
                      <span className="code-chip text-2xl font-semibold leading-none" dir="ltr">{unitLabel}</span>
                    ) : (
                      // No unit joined (deleted out from under the lock) —
                      // fall back to the Arabic name in the normal face, never
                      // the mono/ltr chip.
                      <span className="truncate text-xl font-semibold leading-snug">{lock.name}</span>
                    )}
                    <span className={`${chipCls} shrink-0 ${offline ? chipToneCls.danger : chipToneCls.success}`}>
                      {offline ? <WifiOff className="size-3" /> : <Wifi className="size-3" />}
                      {offline ? 'غير متصل' : 'متصل'}
                    </span>
                  </div>
                  <p className={`flex items-center gap-1.5 ${metaCls}`}>
                    <Building2 className="size-3.5 shrink-0" />
                    <span className="min-w-0">{locationLabel}</span>
                  </p>
                  <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 ${metaCls}`}>
                    {lock.lastSeenAt && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="size-3.5" /> آخر اتصال: {fmt.dateTime(lock.lastSeenAt)}
                      </span>
                    )}
                    <span className={`inline-flex items-center gap-1.5 ${lowBattery ? 'text-warning-foreground' : ''}`}>
                      {lowBattery ? <BatteryLow className="size-3.5" /> : <BatteryFull className="size-3.5" />}
                      البطارية: <span className="code-chip" dir="ltr">{fmt.number(lock.battery)}%</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Fingerprint className="size-3.5" /> معرّف TTLock:
                      {editingExternalId ? (
                        <>
                          <input
                            autoFocus
                            value={externalIdDraft}
                            onChange={(e) => setExternalIdDraft(e.target.value)}
                            dir="ltr"
                            placeholder="1234567"
                            className="code-chip w-24 rounded-md border border-border/70 bg-secondary/40 px-1.5 py-0.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                          <button onClick={saveExternalId} className="text-success-foreground hover:opacity-80" title="حفظ">
                            <Check className="size-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="code-chip" dir="ltr">{lock.externalId || '—'}</span>
                          <button
                            onClick={() => { setExternalIdDraft(lock.externalId ?? ''); setEditingExternalId(true); }}
                            className="text-muted-foreground/70 transition-colors hover:text-primary"
                            title="تعديل معرّف TTLock"
                          >
                            <Pencil className="size-3" />
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-nowrap items-center gap-2">
                  <button
                    onClick={() => setConfirmUnlock(true)}
                    disabled={busy === 'unlock' || offline || missingExternalIdLive}
                    title={offline ? 'القفل غير متصل' : missingExternalIdLive ? 'بلا معرّف TTLock' : undefined}
                    className={lockButtonCls}
                  >
                    <LockOpen /> فتح عن بُعد
                  </button>
                  <button onClick={handleRefresh} disabled={busy === 'refresh'} className={lockButtonSecondaryCls}>
                    <RefreshCw className={busy === 'refresh' ? 'animate-spin' : ''} /> تحديث
                  </button>
                  <button
                    onClick={() => setConfirmDelete(true)}
                    disabled={busy === 'delete'}
                    aria-label="حذف القفل"
                    title="حذف القفل"
                    className={lockIconButtonDangerCls}
                  >
                    <Trash2 />
                  </button>
                  <button onClick={onClose} aria-label="إغلاق" className={lockIconButtonCls}>
                    <X />
                  </button>
                </div>
              </div>

              {missingExternalIdLive && !editingExternalId && (
                <p className={`mt-4 flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium ${chipToneCls.warning}`}>
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  بلا معرّف TTLock — توليد رموز الدخول والفتح عن بُعد لن يعملا حتى يُربط.
                </p>
              )}
            </header>

            {/* ── Access codes ────────────────────────────────────────── */}
            <section className="surface-card p-5">
              <div className="flex items-center justify-between gap-4">
                <SectionHeading icon={KeyRound}>رموز الدخول</SectionHeading>
                <button onClick={() => setShowCodeModal(true)} className={lockButtonCls}>
                  <Plus /> توليد رمز
                </button>
              </div>

              {codesForLock.length === 0 ? (
                <p className={`mt-5 rounded-2xl border border-dashed border-border/70 py-8 text-center ${metaCls}`}>
                  لا توجد رموز على هذا القفل.
                </p>
              ) : (
                <ul className="mt-5 space-y-3">
                  {codesForLock.map((code) => {
                    const st = codeStatusConfig[code.status];
                    const revocable = code.status === 'active' || code.status === 'scheduled';
                    return (
                      <li key={code.id} className={lockRowCls}>
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="code-chip text-lg font-semibold" dir="ltr">{code.code}</span>
                            <span className={`${chipMicroCls} ${chipToneCls[st.tone]}`}>{st.label}</span>
                          </div>
                          <p className={`flex items-center gap-1.5 truncate text-sm ${metaCls}`}>
                            <UserRound className="size-3.5 shrink-0" />
                            {codeTypeLabel[code.type]} — {code.label}
                          </p>
                          <p className={`${metaCls} opacity-80`}>
                            <span className="code-chip">{fmt.date(code.validFrom)}</span>
                            {' ← '}
                            <span className="code-chip">{fmt.date(code.validTo)}</span>
                          </p>
                        </div>
                        {revocable && (
                          <button
                            onClick={() => setRevokeTarget(code)}
                            aria-label={`إلغاء الرمز ${code.code}`}
                            title="إلغاء"
                            className={`${lockIconButtonDangerCls} opacity-70 transition-opacity group-hover:opacity-100`}
                          >
                            <Trash2 />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* ── Activity timeline ───────────────────────────────────── */}
            <section className="surface-card p-5">
              <SectionHeading icon={History}>سجل الحركة</SectionHeading>
              {logsForLock.length === 0 ? (
                <p className={`mt-5 rounded-2xl border border-dashed border-border/70 py-8 text-center ${metaCls}`}>
                  لا توجد أحداث بعد.
                </p>
              ) : (
                <ol className="mt-5 space-y-1">
                  {logsForLock.map((log) => {
                    const cfg = eventConfig[log.event];
                    const Icon = cfg.icon;
                    return (
                      <li key={log.id} className="group relative flex gap-4 pb-5 last:pb-0">
                        {/* Node + connector — the reference's timeline rail.
                            The rail is hidden on the final entry so the line
                            terminates at the last node instead of trailing
                            off into empty space. */}
                        <div className="flex flex-col items-center">
                          <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${chipToneCls[cfg.tone]}`}>
                            <Icon className="size-3.5" />
                          </span>
                          <span className="mt-1 w-px flex-1 bg-border group-last:hidden" />
                        </div>
                        <div className="min-w-0 pt-1">
                          <p className="text-sm font-medium">
                            {cfg.label}
                            {log.actorName ? ` · ${log.actorName}` : ''}
                            {log.codeUsed ? <span className="code-chip text-muted-foreground"> ({log.codeUsed})</span> : ''}
                          </p>
                          {log.note && <p className={metaCls}>{log.note}</p>}
                          <p className={`code-chip mt-0.5 text-[11px] ${metaCls} opacity-70`}>{fmt.dateTime(log.at)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        </div>
      </div>

      {showCodeModal && (
        <GenerateCodeModal lock={lock} onClose={() => setShowCodeModal(false)} onDone={onFlash} />
      )}

      <ConfirmDialog
        open={confirmUnlock}
        title="تأكيد الفتح عن بُعد"
        message={<>سيتم إرسال أمر فتح فوري إلى القفل <strong>&quot;{lock.name}&quot;</strong>. تأكيد الفتح؟</>}
        confirmLabel="فتح الآن"
        tone="primary"
        icon={LockOpen}
        busy={busy === 'unlock'}
        onConfirm={handleUnlock}
        onClose={() => setConfirmUnlock(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="تأكيد حذف القفل"
        message={
          <>
            حذف القفل <strong>&quot;{lock.name}&quot;</strong> نهائياً؟ سيُحذف معه كل رموز الدخول وسجل الحركة الخاصة به، وتصبح
            الوحدة متاحة لإضافة قفل آخر بدلاً منه.
          </>
        }
        confirmLabel="حذف نهائياً"
        tone="destructive"
        icon={Trash2}
        busy={busy === 'delete'}
        onConfirm={handleDelete}
        onClose={() => setConfirmDelete(false)}
      />

      <ConfirmDialog
        open={!!revokeTarget}
        title="تأكيد إلغاء الرمز"
        message={<>إلغاء الرمز <strong>&quot;{revokeTarget?.label}&quot;</strong>؟ لن يعمل هذا الرمز على القفل بعد الإلغاء.</>}
        confirmLabel="إلغاء الرمز"
        tone="destructive"
        icon={Trash2}
        onConfirm={handleRevoke}
        onClose={() => setRevokeTarget(null)}
      />
    </>
  );
}
