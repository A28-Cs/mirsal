'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Package,
  Plus,
  Trash2,
  Loader2,
  Eye,
  EyeOff,
  Star,
  Pencil,
  Check,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import { formatNumber } from '@/lib/time/datetime';
import { confirmDialog } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';
import type { Plan, PlanAudience, BillingPeriod } from '@/types';
import {
  sectionTitleCls,
  cardTitleCls,
  badgeCls,
  buttonCls,
  metricValueCls,
  labelCls,
  emptyStateCls,
} from '@/components/ui/typography';

const ar = (n: number) => formatNumber(n, { language: 'ar', timezone: 'UTC' });

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
  return json.data as T;
}

const AUDIENCE_LABELS: Record<PlanAudience, string> = {
  operator: 'المشغلين والملاك',
  cleaning: 'شركات النظافة',
  maintenance: 'شركات الصيانة',
  // Legacy only (2026-08-24): owners are never billed any more, so this
  // audience is never offered in the create/edit form below (see the
  // `.filter` at the <select>) — kept here only so the one pre-existing
  // hidden 'owner-single' plan still renders a label if ever listed.
  owner: 'الملاك (قديم)',
  all: 'الجميع',
};

const PERIOD_LABELS: Record<BillingPeriod, string> = {
  monthly: 'شهري',
  yearly: 'سنوي',
};

function priceLabel(p: Plan): string {
  if (p.isCustomPrice) return 'حسب الطلب';
  if (p.priceMinor === 0) return 'مجاناً';
  const major = ar(p.priceMinor / 100);
  return `${major} ر.س / ${PERIOD_LABELS[p.period]}`;
}

function limitLabel(n: number): string {
  return n === -1 ? 'غير محدود' : ar(n);
}

interface PlanFormState {
  name: string;
  description: string;
  priceMajor: string; // SAR major units in the form for usability
  isCustomPrice: boolean;
  period: BillingPeriod;
  audience: PlanAudience;
  features: string; // newline separated
  maxUnits: string; // -1 unlimited
  maxUsers: string;
  highlighted: boolean;
  visible: boolean;
  sortOrder: string;
}

function emptyForm(): PlanFormState {
  return {
    name: '',
    description: '',
    priceMajor: '0',
    isCustomPrice: false,
    period: 'monthly',
    audience: 'operator',
    features: '',
    maxUnits: '-1',
    maxUsers: '-1',
    highlighted: false,
    visible: true,
    sortOrder: '0',
  };
}

function formFromPlan(p: Plan): PlanFormState {
  return {
    name: p.name,
    description: p.description ?? '',
    priceMajor: String(p.priceMinor / 100),
    isCustomPrice: p.isCustomPrice,
    period: p.period,
    audience: p.audience,
    features: p.features.join('\n'),
    maxUnits: String(p.maxUnits),
    maxUsers: String(p.maxUsers),
    highlighted: p.highlighted,
    visible: p.visible,
    sortOrder: String(p.sortOrder),
  };
}

function payloadFromForm(f: PlanFormState) {
  const priceMajor = parseFloat(f.priceMajor);
  return {
    name: f.name.trim(),
    description: f.description.trim() || undefined,
    priceMinor: Number.isFinite(priceMajor) ? Math.round(priceMajor * 100) : 0,
    isCustomPrice: f.isCustomPrice,
    period: f.period,
    audience: f.audience,
    features: f.features
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean),
    maxUnits: parseInt(f.maxUnits, 10) || -1,
    maxUsers: parseInt(f.maxUsers, 10) || -1,
    highlighted: f.highlighted,
    visible: f.visible,
    sortOrder: parseInt(f.sortOrder, 10) || 0,
  };
}

function PlansPageContent() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [form, setForm] = useState<PlanFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await getJson<Plan[]>('/api/plans?all=1');
      setPlans(rows);
    } catch (e) {
      console.error('plans load failed', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setError(null);
    setShowForm(true);
  }

  function openEdit(p: Plan) {
    setEditing(p);
    setForm(formFromPlan(p));
    setError(null);
    setShowForm(true);
  }

  async function save() {
    if (!form.name.trim()) {
      setError('اسم الباقة مطلوب');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = payloadFromForm(form);
    try {
      const url = editing ? `/api/plans/${editing.id}` : '/api/plans';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
      setShowForm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ');
    } finally {
      setSaving(false);
    }
  }

  async function toggleField(p: Plan, field: 'visible' | 'highlighted') {
    const next = !p[field];
    setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, [field]: next } : x)));
    try {
      await fetch(`/api/plans/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: next }),
      });
    } catch {
      setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, [field]: !next } : x)));
    }
  }

  async function remove(p: Plan) {
    const ok = await confirmDialog({
      title: 'حذف الباقة؟',
      subject: p.name,
      message: 'لن تعود الباقة متاحة للاشتراكات الجديدة. لا يمكن التراجع.',
      confirmLabel: 'حذف الباقة',
      tone: 'destructive',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/plans/${p.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        if (json?.error === 'plan_in_use') {
          toast.error('تعذّر حذف الباقة لوجود شركات مشتركة فيها. أخفِها بدلاً من حذفها.');
        } else {
          toast.error('تعذّر حذف الباقة. حاول مرة أخرى.');
        }
        return;
      }
      setPlans((prev) => prev.filter((x) => x.id !== p.id));
    } catch {
      toast.error('تعذّر حذف الباقة. تحقّق من الاتصال وحاول مرة أخرى.');
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <PageHero
          badge="خطط الاشتراك"
          badgeIcon={Package}
          title="الباقات"
          description="تحكّم في باقات الاشتراك المعروضة في صفحة الهبوط"
          actions={
            <button onClick={openCreate} className="lux-btn">
              <Plus size={18} /> باقة جديدة
            </button>
          }
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <Loader2 className="animate-spin" size={28} />
        </div>
      ) : plans.length === 0 ? (
        <div className={`text-center py-20 ${emptyStateCls}`}>لا توجد باقات بعد.</div>
      ) : (
        <div className="grid md:grid-cols-3 gap-5">
          {plans.map((p) => (
            <div
              key={p.id}
              className={`rounded-2xl border p-6 flex flex-col ${
                p.highlighted ? 'border-[#C49A6C] ring-2 ring-[#C49A6C]/20' : 'border-gray-100'
              } ${p.visible ? 'bg-white' : 'bg-gray-50 opacity-70'}`}
            >
              <div className="flex items-start justify-between mb-1">
                <h3 className={`${sectionTitleCls} text-[#2B2B2B] flex items-center gap-1.5`}>
                  {p.name}
                  {p.highlighted && <Star size={15} className="text-[#C49A6C] fill-[#C49A6C]" />}
                </h3>
                {!p.visible && (
                  <span className={`${badgeCls} px-2 py-0.5 rounded-full bg-gray-200 text-gray-500`}>
                    مخفية
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400 mb-2">{AUDIENCE_LABELS[p.audience]}</p>
              <div className={`${metricValueCls} text-[#2B2B2B] mb-3`}>{priceLabel(p)}</div>
              {p.description && (
                <p className="text-sm text-gray-500 mb-3">{p.description}</p>
              )}
              <ul className="space-y-1.5 mb-4 flex-1">
                {p.features.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm text-gray-600">
                    <Check size={14} className="text-emerald-500 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
              <div className="text-xs text-gray-400 mb-4 flex gap-4">
                <span>وحدات: {limitLabel(p.maxUnits)}</span>
                <span>مستخدمين: {limitLabel(p.maxUsers)}</span>
              </div>
              <div className="flex items-center gap-1.5 border-t border-gray-100 pt-3">
                <button
                  onClick={() => openEdit(p)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-[#2B2B2B] hover:bg-gray-50 rounded-lg ${buttonCls}`}
                >
                  <Pencil size={15} /> تعديل
                </button>
                <button
                  onClick={() => toggleField(p, 'visible')}
                  title={p.visible ? 'إخفاء' : 'إظهار'}
                  className="p-2 text-gray-500 hover:bg-gray-50 rounded-lg"
                >
                  {p.visible ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
                <button
                  onClick={() => toggleField(p, 'highlighted')}
                  title="تمييز"
                  className={`p-2 rounded-lg hover:bg-gray-50 ${
                    p.highlighted ? 'text-[#C49A6C]' : 'text-gray-400'
                  }`}
                >
                  <Star size={16} className={p.highlighted ? 'fill-[#C49A6C]' : ''} />
                </button>
                <button
                  onClick={() => remove(p)}
                  title="حذف"
                  className="p-2 text-red-400 hover:bg-red-50 rounded-lg"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <CreateModalShell
          icon={<Package size={19} />}
          title={editing ? 'تعديل الباقة' : 'باقة جديدة'}
          subtitle={editing ? 'حدّث تفاصيل الباقة وحدودها' : 'أنشئ باقة اشتراك جديدة'}
          onClose={() => setShowForm(false)}
          onSubmit={(e) => { e.preventDefault(); save(); }}
          actions={
            <PrimaryAction disabled={saving}>
              {saving ? <Loader2 className="animate-spin" size={16} /> : <Check size={18} />}
              <span>{editing ? 'حفظ' : 'إنشاء'}</span>
            </PrimaryAction>
          }
          preview={
            <PreviewCard>
              <div className="flex items-center justify-between">
                <span className={`rounded-full bg-[#F3E9DC] px-2.5 py-0.5 text-[#A87F50] ${badgeCls}`}>
                  {form.period === 'yearly' ? 'سنوي' : 'شهري'}
                </span>
                {form.highlighted && <span className={`text-[#C49A6C] ${badgeCls}`}>مميّزة ★</span>}
              </div>
              <div className={`mt-3 truncate ${cardTitleCls} text-[#2B2B2B]`}>{form.name.trim() || 'اسم الباقة'}</div>
              <div className={`mt-1 ${metricValueCls} text-[#2B2B2B]`} dir="ltr" style={{ textAlign: 'right' }}>
                {form.isCustomPrice ? 'حسب الطلب' : (form.priceMajor ? `${form.priceMajor} ` : '0 ')}
                {!form.isCustomPrice && <span className={`${labelCls} text-[#6E6E6E]`}>ر.س</span>}
              </div>
              <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6E6E6E]">حد الوحدات</span>
                  <span className="font-medium text-[#2B2B2B]">{form.maxUnits === '-1' ? 'غير محدود' : (form.maxUnits || '—')}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6E6E6E]">حد المستخدمين</span>
                  <span className="font-medium text-[#2B2B2B]">{form.maxUsers === '-1' ? 'غير محدود' : (form.maxUsers || '—')}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6E6E6E]">الظهور</span>
                  <span className="font-medium text-[#2B2B2B]">{form.visible ? 'مرئية' : 'مخفية'}</span>
                </div>
              </div>
            </PreviewCard>
          }
        >
              <FormSection n={1} title="تعريف الباقة">
              <Field label="اسم الباقة">
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className={inputCls}
                  placeholder="مثال: احترافي"
                />
              </Field>
              <Field label="الوصف">
                <input
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className={inputCls}
                  placeholder="وصف قصير يظهر تحت الاسم"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="السعر (ر.س) — 0 = مجاناً">
                  <input
                    type="number"
                    min="0"
                    value={form.priceMajor}
                    onChange={(e) => setForm((f) => ({ ...f, priceMajor: e.target.value }))}
                    disabled={form.isCustomPrice}
                    className={`${inputCls} disabled:opacity-50`}
                  />
                  <label className={`mt-1.5 flex items-center gap-2 text-gray-600 cursor-pointer ${labelCls}`}>
                    <input
                      type="checkbox"
                      checked={form.isCustomPrice}
                      onChange={(e) => setForm((f) => ({ ...f, isCustomPrice: e.target.checked }))}
                    />
                    سعر مخصص (حسب الطلب)
                  </label>
                </Field>
                <Field label="الدورة">
                  <select
                    value={form.period}
                    onChange={(e) => setForm((f) => ({ ...f, period: e.target.value as BillingPeriod }))}
                    className={inputCls}
                  >
                    <option value="monthly">شهري</option>
                    <option value="yearly">سنوي</option>
                  </select>
                </Field>
              </div>
              <Field label="الفئة المستهدفة">
                <select
                  value={form.audience}
                  onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value as PlanAudience }))}
                  className={inputCls}
                >
                  {/* 'owner' excluded from new/edited choices — owners are never
                      billed any more — except when it's already the value being
                      edited (the legacy hidden 'owner-single' plan), so opening
                      it for edit never hits a value-not-in-options mismatch. */}
                  {(Object.entries(AUDIENCE_LABELS) as [PlanAudience, string][])
                    .filter(([value]) => value !== 'owner' || form.audience === 'owner')
                    .map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                </select>
              </Field>
              <Field label="المميزات (كل ميزة في سطر)">
                <textarea
                  rows={5}
                  value={form.features}
                  onChange={(e) => setForm((f) => ({ ...f, features: e.target.value }))}
                  className={inputCls}
                  placeholder={'حتى 30 وحدة\nمستخدمين غير محدود\nأقفال ذكية'}
                />
              </Field>
              </FormSection>

              <FormSection n={2} title="الحدود والظهور">
              <div className="grid grid-cols-3 gap-3">
                <Field label="حد الوحدات (-1 لا محدود)">
                  <input
                    type="number"
                    value={form.maxUnits}
                    onChange={(e) => setForm((f) => ({ ...f, maxUnits: e.target.value }))}
                    className={inputCls}
                  />
                </Field>
                <Field label="حد المستخدمين (-1 لا محدود)">
                  <input
                    type="number"
                    value={form.maxUsers}
                    onChange={(e) => setForm((f) => ({ ...f, maxUsers: e.target.value }))}
                    className={inputCls}
                  />
                </Field>
                <Field label="الترتيب">
                  <input
                    type="number"
                    value={form.sortOrder}
                    onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="flex items-center gap-6">
                <label className={`flex items-center gap-2 text-gray-700 cursor-pointer ${labelCls}`}>
                  <input
                    type="checkbox"
                    checked={form.visible}
                    onChange={(e) => setForm((f) => ({ ...f, visible: e.target.checked }))}
                  />
                  مرئية في صفحة الهبوط
                </label>
                <label className={`flex items-center gap-2 text-gray-700 cursor-pointer ${labelCls}`}>
                  <input
                    type="checkbox"
                    checked={form.highlighted}
                    onChange={(e) => setForm((f) => ({ ...f, highlighted: e.target.checked }))}
                  />
                  مميّزة
                </label>
              </div>
              {error && <p className="text-sm text-red-500">{error}</p>}
              </FormSection>
        </CreateModalShell>
      )}
    </div>
  );
}

const inputCls = 'lux-input w-full';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className={`block text-gray-500 mb-1.5 ${labelCls}`}>{label}</label>
      {children}
    </div>
  );
}

export default function PlansPage() {
  return (
    <RouteGuard>
      <PlansPageContent />
    </RouteGuard>
  );
}
