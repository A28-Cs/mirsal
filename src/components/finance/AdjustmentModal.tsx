'use client';

import { useEffect, useState } from 'react';
import { Receipt, Loader2, Building2 } from 'lucide-react';
import { useAppStore } from '@/store';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import { badgeCls, metricValueCls, labelCls } from '@/components/ui/typography';
import { useFormat } from '@/lib/time/useFormat';

// Client-side PREVIEW ONLY of the administrative fee — mirrors the rounding
// rule in lib/finance/admin-fee.ts (half-up, whole SAR) but is duplicated
// here rather than imported, since that module pulls in server-only deps
// (prisma). The server recomputes and persists the authoritative figure.
function previewAdminFee(amount: number, ratePct: number): number {
  return Math.max(0, Math.round((Math.abs(amount) * ratePct) / 100));
}

/**
 * "تسوية جديدة" — records a standalone corrective ledger entry via
 * POST /api/finance/adjustments. Amount is SIGNED: a positive number is a
 * credit-like adjustment (increases balance), a negative number is a
 * debit-like adjustment (decreases balance). The entry need not tie to any
 * booking (that is the whole point of a manual adjustment).
 */
export default function AdjustmentModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const fmt = useFormat();
  const { properties } = useAppStore();

  const [amount, setAmount] = useState<string>('');
  const [sign, setSign] = useState<'credit' | 'debit'>('credit');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [chargeAdminFee, setChargeAdminFee] = useState(true);
  const [feeRate, setFeeRate] = useState(4);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Best-effort preview of the current rate (admin-only endpoint — falls back
  // to the 4% default silently for any role that can't read it).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/admin-fee');
        const json = await res.json();
        if (alive && res.ok && json?.ok && typeof json.data?.rate === 'number') {
          setFeeRate(json.data.rate);
        }
      } catch {
        /* preview-only, keep default */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const numeric = Number(amount);
  const canSubmit =
    description.trim().length > 0 &&
    amount.trim() !== '' &&
    !Number.isNaN(numeric) &&
    numeric > 0 &&
    !saving;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);

    // signed amount: credit = +, debit = −
    const signed = sign === 'debit' ? -Math.abs(numeric) : Math.abs(numeric);

    try {
      const res = await fetch('/api/finance/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: signed,
          description: description.trim(),
          category: category.trim() || undefined,
          notes: notes.trim() || undefined,
          date: date || undefined,
          propertyId: propertyId || undefined,
          chargeAdminFee,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `فشل الحفظ (${res.status})`);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تسجيل التسوية');
    } finally {
      setSaving(false);
    }
  }

  const propertyName = properties.find((p) => p.id === propertyId)?.nameAr;
  const previewAmount = amount.trim() !== '' && !Number.isNaN(numeric) ? Math.abs(numeric) : 0;
  const previewFee = chargeAdminFee ? previewAdminFee(previewAmount, feeRate) : 0;

  return (
    <CreateModalShell
      icon={<Receipt size={19} />}
      title="تسوية جديدة"
      subtitle="قيد تصحيحي مستقل لا يرتبط بحجز"
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}
      maxWidth="max-w-3xl"
      actions={
        <PrimaryAction disabled={!canSubmit}>
          {saving ? <Loader2 size={18} className="animate-spin" /> : <Receipt size={18} />}
          <span>حفظ التسوية</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className={`rounded-full px-2.5 py-0.5 ${badgeCls} ${sign === 'debit' ? 'bg-[#FCEBEB] text-[#A32D2D]' : 'bg-[#E1F5EE] text-[#0F6E56]'}`}>
              {sign === 'debit' ? 'خصم (مدين −)' : 'إضافة (دائن +)'}
            </span>
            <span className={`${badgeCls} text-[#9A9A9A]`}>تسوية جديدة</span>
          </div>
          <div className={`mt-3 ${metricValueCls}`} style={{ color: sign === 'debit' ? '#A32D2D' : '#0F6E56', direction: 'ltr', textAlign: 'right' }}>
            {sign === 'debit' ? '−' : '+'}{fmt.money(previewAmount)}
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="shrink-0 text-[#6E6E6E]">الوصف</span>
              <span className="text-end font-medium text-[#2B2B2B] line-clamp-2">{description.trim() || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Building2 size={14} className="text-[#C49A6C]" /> العقار</span>
              <span className="truncate font-medium text-[#2B2B2B]">{propertyName || 'بدون عقار'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6E6E]">المصاريف الإدارية ({feeRate}٪)</span>
              <span className="font-medium text-[#A87F50]">
                {chargeAdminFee ? fmt.money(previewFee) : 'بدون رسوم'}
              </span>
            </div>
          </div>
        </PreviewCard>
      }
    >
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2 mb-3">{error}</div>
          )}
          <FormSection n={1} title="بيانات التسوية">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>النوع</label>
              <select value={sign} onChange={e => setSign(e.target.value as 'credit' | 'debit')} className="lux-input w-full">
                <option value="credit">إضافة (دائن +)</option>
                <option value="debit">خصم (مدين −)</option>
              </select>
            </div>
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>المبلغ (ر.س) *</label>
              <input
                type="number" min={0} inputMode="numeric" placeholder="0"
                value={amount} onChange={e => setAmount(e.target.value)}
                className="lux-input w-full"
              />
            </div>
          </div>

          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>الوصف *</label>
            <input
              type="text" placeholder="سبب التسوية…" value={description}
              onChange={e => setDescription(e.target.value)} className="lux-input w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>الفئة</label>
              <input type="text" placeholder="اختياري" value={category} onChange={e => setCategory(e.target.value)} className="lux-input w-full" />
            </div>
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>التاريخ</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} className="lux-input w-full" />
            </div>
          </div>

          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>العقار (اختياري)</label>
            <select value={propertyId} onChange={e => setPropertyId(e.target.value)} className="lux-input w-full">
              <option value="">بدون عقار محدد</option>
              {properties.map(p => <option key={p.id} value={p.id}>{p.nameAr}</option>)}
            </select>
          </div>

          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>ملاحظات</label>
            <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="اختياري" className="lux-input w-full" />
          </div>

          <label className="flex items-center gap-2 text-sm text-[#2B2B2B] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={chargeAdminFee}
              onChange={e => setChargeAdminFee(e.target.checked)}
              className="h-4 w-4 rounded border-[#E5D5C0] text-[#C49A6C] focus:ring-[#C49A6C]"
            />
            احتساب المصاريف الإدارية ({feeRate}٪)
          </label>
          </FormSection>
    </CreateModalShell>
  );
}
