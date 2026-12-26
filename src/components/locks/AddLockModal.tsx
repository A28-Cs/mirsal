'use client';

// AddLockModal — extracted verbatim (logic unchanged) from the pre-redesign
// locks/page.tsx, where it lived as a ~300-line inline component alongside
// LocksPageContent. Only the chrome was restyled: literal hex utilities
// (#C49A6C, #F3E9DC, gray-*, …) replaced with the app's semantic design
// tokens so the modal darkens correctly (see globals.css's dark-mode remap,
// which covers Tailwind palette classes and a fixed allowlist of legacy hex
// — NOT arbitrary new hex). CreateModalShell itself (the shared two-column
// create-popup frame used by 13+ other modals) is untouched.

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useAppStore } from '@/store';
import SearchableSelect from '@/components/ui/SearchableSelect';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import { buildUnitOptions } from '@/lib/unit-options';
import { badgeCls, cardTitleCls, labelCls } from '@/components/ui/typography';
import { KeyRound, Building2, History, Info, Settings, RefreshCw } from 'lucide-react';

export default function AddLockModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (lockId: string | null, msg: string) => void;
}) {
  const addSmartLock = useAppStore((s) => s.addSmartLock);
  const units = useAppStore((s) => s.units);
  const properties = useAppStore((s) => s.properties);
  const smartLocks = useAppStore((s) => s.smartLocks);
  const lockProviderLive = useAppStore((s) => s.lockProviderLive);
  const isAdmin = useAppStore((s) => s.currentUser?.role === 'admin');

  const [name, setName] = useState('');
  const [unitId, setUnitId] = useState('');
  const [externalId, setExternalId] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  // TTLock lock picker — lets an admin choose the lock by name instead of
  // hand-copying the numeric lockId out of the TTLock/Sciener app. Falls back
  // to manual entry when the account fetch fails or nothing is found.
  const [ttlockLocks, setTtlockLocks] = useState<
    { lockId: number; lockName: string; lockMac: string | null }[] | null
  >(null);
  const [ttlockLoading, setTtlockLoading] = useState(false);
  const [ttlockError, setTtlockError] = useState('');
  const [manualEntry, setManualEntry] = useState(false);
  const [ttlockReloadKey, setTtlockReloadKey] = useState(0);
  const reloadTtlockLocks = () => setTtlockReloadKey((k) => k + 1);

  useEffect(() => {
    if (!(lockProviderLive && isAdmin)) return;
    let alive = true;
    (async () => {
      setTtlockLoading(true);
      setTtlockError('');
      try {
        const res = await fetch('/api/admin/settings/ttlock/locks');
        const json = await res.json();
        if (!alive) return;
        if (res.ok && json?.ok) {
          setTtlockLocks(json.data?.locks ?? []);
          if (json.data?.error) setTtlockError(json.data.error);
        } else {
          setTtlockError('تعذّر جلب قائمة الأقفال من TTLock');
        }
      } catch {
        if (alive) setTtlockError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setTtlockLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [lockProviderLive, isAdmin, ttlockReloadKey]);

  // A TTLock lockId already assigned to another VIORA lock can't be reused.
  const takenExternalIds = useMemo(
    () => new Set(smartLocks.map((l) => l.externalId).filter(Boolean)),
    [smartLocks],
  );
  const ttlockOptions = useMemo(
    () =>
      (ttlockLocks ?? [])
        .filter((l) => !takenExternalIds.has(String(l.lockId)))
        .map((l) => ({
          value: String(l.lockId),
          label: l.lockName,
          hint: l.lockMac ?? undefined,
        })),
    [ttlockLocks, takenExternalIds],
  );
  const showPicker = lockProviderLive && isAdmin && !manualEntry && (ttlockLoading || ttlockOptions.length > 0);

  // A unit can hold only one lock (unitId is unique) — exclude taken units.
  const takenUnitIds = useMemo(
    () => new Set(smartLocks.map((l) => l.unitId)),
    [smartLocks],
  );
  const availableUnits = useMemo(
    () => units.filter((u) => !takenUnitIds.has(u.id)),
    [units, takenUnitIds],
  );
  const unitOptions = useMemo(
    () => buildUnitOptions(availableUnits, properties),
    [availableUnits, properties],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!name.trim()) {
      setErr('أدخل اسماً للقفل');
      return;
    }
    if (!unitId) {
      setErr('اختر الوحدة المرتبطة بالقفل');
      return;
    }
    if (lockProviderLive && !externalId.trim()) {
      setErr('أدخل معرّف القفل (lockId) من حساب TTLock — مطلوب في الوضع الحقيقي لتوليد رموز الدخول والفتح عن بُعد.');
      return;
    }
    setSaving(true);
    const created = await addSmartLock({
      name: name.trim(),
      unitId,
      provider: 'ttlock',
      externalId: externalId.trim() || undefined,
    });
    setSaving(false);
    if (created) {
      onDone(created.id, `تمت إضافة القفل "${created.name}"`);
      onClose();
    } else {
      setErr('تعذّرت إضافة القفل — قد تكون الوحدة مرتبطة بقفل بالفعل.');
    }
  };

  const selectedUnitLabel = unitOptions.find((o) => o.value === unitId)?.label;

  return (
    <CreateModalShell
      icon={<KeyRound size={19} />}
      title="إضافة قفل ذكي"
      subtitle="اربط قفلاً ذكياً بوحدة للتحكم عن بُعد"
      onClose={onClose}
      onSubmit={handleSubmit}
      maxWidth="max-w-3xl"
      actions={
        <PrimaryAction disabled={saving}>
          <KeyRound size={18} />
          <span>{saving ? 'جارٍ الإضافة…' : 'إضافة القفل'}</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className={`rounded-full bg-primary/10 px-2.5 py-0.5 ${badgeCls} text-primary`}>قفل ذكي</span>
            <span className={`${badgeCls} text-muted-foreground`}>{lockProviderLive ? 'وضع حقيقي' : 'محاكاة'}</span>
          </div>
          <div className={`mt-3 truncate ${cardTitleCls} text-foreground`}>
            {name.trim() || 'اسم القفل سيظهر هنا'}
          </div>
          <div className="mt-3 space-y-2 border-t pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-muted-foreground"><Building2 size={14} className="text-primary" /> الوحدة</span>
              <span className="truncate font-medium text-foreground">{selectedUnitLabel || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-muted-foreground"><KeyRound size={14} className="text-primary" /> المزوّد</span>
              <span className="font-medium text-foreground">TTLock</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-muted-foreground"><History size={14} className="text-primary" /> المعرّف</span>
              <span className="truncate font-medium text-foreground" dir="ltr">{externalId.trim() || '—'}</span>
            </div>
          </div>
        </PreviewCard>
      }
    >
      {!lockProviderLive && (
        <div className="rounded-xl border border-primary/40 bg-primary/10 p-3.5">
          <div className="flex items-start gap-2.5">
            <Info size={18} className="mt-0.5 shrink-0 text-primary" />
            <div className="text-[13px] leading-relaxed text-foreground">
              <p className="mb-0.5 font-semibold text-foreground">
                النظام حالياً في وضع المحاكاة
              </p>
              <p className="text-muted-foreground">
                الأقفال المُضافة الآن ستعمل بشكل تجريبي (بدون ربط بجهاز حقيقي).
                لتشغيل الأقفال فعلياً — الفتح عن بُعد وتوليد رموز الدخول —
                اربط حساب TTLock من الإعدادات.
              </p>
              {isAdmin ? (
                <Link
                  href="/settings"
                  onClick={onClose}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <Settings size={14} /> فتح إعدادات TTLock لتفعيل الوضع الحقيقي
                </Link>
              ) : (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  يتطلّب التفعيل صلاحية مدير النظام (Admin).
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <FormSection n={1} title="تفاصيل القفل">
        <div>
          <label className={`block ${labelCls} mb-1.5 text-muted-foreground`}>اسم القفل</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثال: قفل الباب الرئيسي"
            className="lux-input w-full"
          />
        </div>

        <div>
          <label className={`block ${labelCls} mb-1.5 text-muted-foreground`}>الوحدة المرتبطة</label>
          <SearchableSelect
            options={unitOptions}
            value={unitId}
            onChange={setUnitId}
            placeholder="اختر الوحدة"
            searchPlaceholder="ابحث عن وحدة"
            emptyText="لا توجد وحدات متاحة (كل الوحدات مرتبطة بأقفال)"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            كل وحدة يمكن ربطها بقفل واحد فقط. الوحدات المرتبطة مسبقاً مخفية.
          </p>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className={`block ${labelCls} text-muted-foreground`}>
              معرّف القفل في TTLock (lockId) {lockProviderLive ? '— مطلوب' : '— اختياري'}
            </label>
            {lockProviderLive && isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (showPicker) {
                    setManualEntry(true);
                  } else {
                    setManualEntry(false);
                    reloadTtlockLocks();
                  }
                }}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {showPicker ? 'إدخال يدوي' : 'اختيار من قائمة TTLock'}
              </button>
            )}
          </div>

          {showPicker ? (
            <>
              <div className="flex items-center gap-2">
                <SearchableSelect
                  options={ttlockOptions}
                  value={externalId}
                  onChange={setExternalId}
                  placeholder={ttlockLoading ? 'جارٍ تحميل الأقفال…' : 'اختر القفل من حساب TTLock'}
                  searchPlaceholder="ابحث باسم القفل"
                  emptyText="لا توجد أقفال متاحة (غير مرتبطة بعد)"
                  disabled={ttlockLoading}
                  clearable
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={reloadTtlockLocks}
                  disabled={ttlockLoading}
                  title="تحديث القائمة من TTLock"
                  className="shrink-0 rounded-xl border border-input bg-card p-2.5 text-muted-foreground hover:bg-primary/10 disabled:opacity-50"
                >
                  <RefreshCw size={16} className={ttlockLoading ? 'animate-spin' : ''} />
                </button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                مسحوبة مباشرة من حساب TTLock المُفعّل في الإعدادات. الأقفال المرتبطة بقفل آخر مسبقاً مخفية.
              </p>
            </>
          ) : (
            <>
              <input
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                dir="ltr"
                placeholder="مثال: 1234567"
                className="lux-input w-full"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {ttlockError
                  ? `تعذّر جلب القائمة من TTLock (${ttlockError}) — أدخل الرقم يدوياً.`
                  : lockProviderLive
                    ? 'رقم القفل كما يظهر في حساب TTLock — مطلوب لربط القفل بالجهاز الحقيقي.'
                    : 'رقم القفل كما يظهر في حساب TTLock. اتركه فارغاً في وضع المحاكاة.'}
              </p>
            </>
          )}
        </div>

        {err && (
          <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {err}
          </div>
        )}
      </FormSection>
    </CreateModalShell>
  );
}
