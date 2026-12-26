'use client';

import { useEffect, useMemo, useState } from 'react';
import { X, ArrowLeftRight, Loader2, Landmark } from 'lucide-react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';

// Client-side PREVIEW ONLY — mirrors the rounding rule in
// lib/finance/admin-fee.ts (half-up, whole SAR); duplicated here rather than
// imported since that module pulls in server-only deps (prisma). The server
// recomputes and persists the authoritative figure in recordOwnerSettlement.
function previewAdminFee(amount: number, ratePct: number): number {
  return Math.max(0, Math.round((Math.abs(amount) * ratePct) / 100));
}

/**
 * "تحويل / تسوية مالك" — posts either an internal account transfer or an
 * owner settlement payout via POST /api/transfers.
 *   - internal          → money moved between two business accounts.
 *   - owner_settlement   → payout to an owner; the server posts a negative
 *                          `settlement` ledger tx + flags the owner as paid.
 */
export default function TransferModal({
  onClose,
  onSaved,
  initialKind,
  initialOwnerId,
  initialAmount,
  companyId,
  initialSettleAccountIds,
}: {
  onClose: () => void;
  onSaved: () => void;
  /** Pre-select the "owner_settlement" tab instead of the "internal" default. */
  initialKind?: 'internal' | 'owner_settlement';
  /** Pre-select an owner (used when settling from that owner's own card). */
  initialOwnerId?: string;
  /** Pre-fill the amount field (e.g. the owner's current balance due). */
  initialAmount?: number;
  /**
   * Admin-only: tags the transfer to a specific company (e.g. when opened
   * from inside a company's detail view) instead of the caller's own scope.
   * Ignored server-side for non-admins. See POST /api/transfers.
   */
  companyId?: string;
  /**
   * OwnerAccount ledger row ids to flag paid as part of this settlement (e.g.
   * the owner's currently-unpaid rows for one company). Without this the
   * settlement still moves money but the owner's displayed balance due never
   * decreases — see recordOwnerSettlement in src/lib/finance/transfers.ts.
   */
  initialSettleAccountIds?: string[];
}) {
  const fmt = useFormat();
  const { users, properties } = useAppStore();

  const owners = useMemo(() => users.filter(u => u.role === 'owner'), [users]);

  const [kind, setKind] = useState<'internal' | 'owner_settlement'>(initialKind ?? 'internal');
  const [amount, setAmount] = useState(initialAmount != null ? String(initialAmount) : '');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  // internal
  const [fromAccount, setFromAccount] = useState('');
  const [toAccount, setToAccount] = useState('');
  // owner settlement
  const [ownerId, setOwnerId] = useState(initialOwnerId ?? '');
  const [propertyId, setPropertyId] = useState('');
  const [execute, setExecute] = useState(true);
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

  // The payout destination: the selected owner's self-declared bank account
  // (settings «الحساب البنكي», carried on the user row by mapUser). Display
  // only — the transfer itself is recorded the same either way.
  const selectedOwner = useMemo(
    () => owners.find((o) => o.id === ownerId) ?? null,
    [owners, ownerId],
  );

  const numeric = Number(amount);
  const amountValid = amount.trim() !== '' && !Number.isNaN(numeric) && numeric > 0;
  const canSubmit =
    amountValid &&
    !saving &&
    (kind === 'owner_settlement'
      ? ownerId !== ''
      : fromAccount.trim() !== '' && toAccount.trim() !== '');

  async function handleSubmit() {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);

    const payload =
      kind === 'owner_settlement'
        ? {
            type: 'owner_settlement' as const,
            amount: Math.abs(numeric),
            ownerId,
            propertyId: propertyId || undefined,
            description: description.trim() || undefined,
            reference: reference.trim() || undefined,
            notes: notes.trim() || undefined,
            execute,
            companyId,
            settleAccountIds: initialSettleAccountIds,
          }
        : {
            type: 'internal' as const,
            amount: Math.abs(numeric),
            fromAccount: fromAccount.trim(),
            toAccount: toAccount.trim(),
            description: description.trim() || undefined,
            reference: reference.trim() || undefined,
            notes: notes.trim() || undefined,
            execute,
            companyId,
          };

    try {
      const res = await fetch('/api/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `فشل الحفظ (${res.status})`);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تنفيذ العملية');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-[#2B2B2B]/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-[#F0EBE3]">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-sky-100 rounded-lg"><ArrowLeftRight size={18} className="text-sky-600" /></div>
            <div>
              <h2 className="text-lg font-bold text-[#2B2B2B]">تحويل / تسوية مالك</h2>
              <p className="text-xs text-[#6E6E6E]">تحويل بين الحسابات أو صرف مستحقات مالك</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{error}</div>
          )}

          {/* kind switch */}
          <div className="grid grid-cols-2 gap-2 bg-[#FAF7F2] p-1 rounded-xl">
            <button
              type="button" onClick={() => setKind('internal')}
              className={`py-2 rounded-lg text-sm font-medium transition-colors ${kind === 'internal' ? 'bg-white shadow text-[#2B2B2B]' : 'text-[#6E6E6E]'}`}
            >
              تحويل داخلي
            </button>
            <button
              type="button" onClick={() => setKind('owner_settlement')}
              className={`py-2 rounded-lg text-sm font-medium transition-colors ${kind === 'owner_settlement' ? 'bg-white shadow text-[#2B2B2B]' : 'text-[#6E6E6E]'}`}
            >
              تسوية مالك
            </button>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1">المبلغ (ر.س) *</label>
            <input type="number" min={0} inputMode="numeric" placeholder="0" value={amount} onChange={e => setAmount(e.target.value)} className="lux-input w-full" />
          </div>

          {kind === 'internal' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-[#6E6E6E] mb-1">من حساب *</label>
                <input type="text" placeholder="مثال: الصندوق" value={fromAccount} onChange={e => setFromAccount(e.target.value)} className="lux-input w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#6E6E6E] mb-1">إلى حساب *</label>
                <input type="text" placeholder="مثال: البنك" value={toAccount} onChange={e => setToAccount(e.target.value)} className="lux-input w-full" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-[#6E6E6E] mb-1">المالك *</label>
                <select value={ownerId} onChange={e => setOwnerId(e.target.value)} className="lux-input w-full">
                  <option value="">اختر المالك</option>
                  {owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-[#6E6E6E] mb-1">العقار (اختياري)</label>
                <select value={propertyId} onChange={e => setPropertyId(e.target.value)} className="lux-input w-full">
                  <option value="">الكل</option>
                  {properties.filter(p => !ownerId || p.ownerId === ownerId).map(p => <option key={p.id} value={p.id}>{p.nameAr}</option>)}
                </select>
              </div>
            </div>
          )}

          {kind === 'owner_settlement' && selectedOwner && (
            <div className="rounded-xl border border-[#F0EBE3] bg-[#FAF7F2] px-3 py-2.5 text-sm">
              <div className="flex items-center gap-1.5 font-semibold text-[#6E4B27] mb-1">
                <Landmark size={14} /> الحساب البنكي للمالك
              </div>
              {selectedOwner.bankIban ? (
                <div className="space-y-0.5 text-[#2B2B2B]">
                  <p>{selectedOwner.bankName} — {selectedOwner.bankAccountHolder}</p>
                  <p dir="ltr" className="text-left font-mono text-xs text-[#6E6E6E]">{selectedOwner.bankIban}</p>
                </div>
              ) : (
                <p className="text-xs text-[#6E6E6E]">لم يُضِف المالك حسابه البنكي بعد</p>
              )}
            </div>
          )}

          {kind === 'owner_settlement' && amountValid && (
            <div className="rounded-xl border border-[#E5D5C0] bg-[#F3EADF] px-3 py-2.5 text-sm space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[#6E4B27]">المصاريف الإدارية ({feeRate}٪)</span>
                <span className="font-medium text-[#A32D2D]">−{fmt.money(previewAdminFee(numeric, feeRate))}</span>
              </div>
              <div className="flex items-center justify-between font-semibold">
                <span className="text-[#6E4B27]">صافي المحوَّل بعد المصاريف الإدارية</span>
                <span className="text-[#0F6E56]">
                  {fmt.money(Math.max(0, Math.abs(numeric) - previewAdminFee(numeric, feeRate)))}
                </span>
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1">الوصف</label>
            <input type="text" placeholder="اختياري" value={description} onChange={e => setDescription(e.target.value)} className="lux-input w-full" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-[#6E6E6E] mb-1">مرجع / رقم عملية</label>
              <input type="text" placeholder="اختياري" value={reference} onChange={e => setReference(e.target.value)} className="lux-input w-full" />
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-sm text-[#6E4B27] cursor-pointer select-none">
                <input type="checkbox" checked={execute} onChange={e => setExecute(e.target.checked)} className="w-4 h-4 accent-[#C49A6C]" />
                تنفيذ فوري (مكتمل)
              </label>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1">ملاحظات</label>
            <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="اختياري" className="lux-input w-full" />
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button" disabled={!canSubmit} onClick={handleSubmit}
              className="flex-1 flex items-center justify-center gap-2 lux-btn disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 size={18} className="animate-spin" /> : <ArrowLeftRight size={18} />}
              <span>{kind === 'owner_settlement' ? 'صرف التسوية' : 'تنفيذ التحويل'}</span>
            </button>
            <button type="button" onClick={onClose} className="px-4 py-2.5 border border-[#E5D5C0] text-[#6E4B27] rounded-xl hover:bg-[#F3EADF] transition-colors text-sm">
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
