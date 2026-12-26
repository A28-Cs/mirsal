'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { X, Scale, Loader2, Download } from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import type { TransactionType, PartyAccount } from '@/types';

// Mirror of the server LedgerLine / ConsolidatedLedger shapes returned by
// GET /api/finance/party-accounts/:id (see src/lib/finance/party-accounts.ts
// -> getPartyLedger, which reuses buildConsolidatedLedger).
interface LedgerLine {
  id: string;
  date: string;
  type: TransactionType;
  description: string;
  category: string;
  amount: number;
  delta: number;
  balance: number;
  ownerId?: string;
  propertyId?: string;
  bookingId?: string;
  notes?: string;
  reversesId?: string;
}
interface ConsolidatedLedger {
  scope: 'company' | 'owner';
  scopeId?: string;
  from?: string;
  to?: string;
  generatedAt: string;
  openingBalance: number;
  closingBalance: number;
  summary: {
    totalRevenue: number;
    totalExpenses: number;
    totalCommissions: number;
    totalAdjustments: number;
    totalSettlements: number;
    totalTransfers: number;
    totalAdminFees: number;
    netBalance: number;
    openingBalance: number;
    entryCount: number;
  };
  lines: LedgerLine[];
}

const TYPE_LABEL: Record<TransactionType, string> = {
  revenue: 'إيراد',
  expense: 'مصروف',
  commission: 'عمولة',
  adjustment: 'تسوية',
  corrective_entry: 'قيد تصحيحي',
  settlement: 'تسوية مالك',
  transfer: 'تحويل',
};

/**
 * Drill-down ledger for a single party (الحسابات الجارية), backed by
 * GET /api/finance/party-accounts/:id. Modelled on ConsolidatedLedgerModal —
 * same fetch/CSV conventions — but scoped to one counterparty instead of an
 * owner's Statement of Account.
 */
export default function PartyLedgerModal({
  party,
  initialFrom = '',
  initialTo = '',
  onClose,
}: {
  party: PartyAccount;
  initialFrom?: string;
  initialTo?: string;
  onClose: () => void;
}) {
  const fmt = useFormat();
  const money = (n: number) => `${fmt.money(n)}`;

  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);

  const [ledger, setLedger] = useState<ConsolidatedLedger | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('type', party.partyType);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const res = await fetch(`/api/finance/party-accounts/${party.partyId}?${params.toString()}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        throw new Error(body?.error ?? `فشل التحميل (${res.status})`);
      }
      setLedger(body.data as ConsolidatedLedger);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل كشف حساب الطرف');
      setLedger(null);
    } finally {
      setLoading(false);
    }
  }, [party.partyType, party.partyId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const summaryAdminFees = useMemo(() => ledger?.summary.totalAdminFees ?? 0, [ledger]);

  function handleExport() {
    if (!ledger) return;
    const escape = (v: string | number) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = ['التاريخ', 'النوع', 'الوصف', 'الفئة', 'الحركة', 'الرصيد'];
    const rows = ledger.lines.map((l) =>
      [l.date, TYPE_LABEL[l.type], l.description, l.category, l.delta, l.balance].map(escape).join(','),
    );
    const meta = [
      '',
      ['', '', '', '', 'الرصيد الافتتاحي', ledger.openingBalance].map(escape).join(','),
      ['', '', '', '', 'الرصيد الختامي', ledger.closingBalance].map(escape).join(','),
      ['', '', '', '', 'إجمالي المصاريف الإدارية', summaryAdminFees].map(escape).join(','),
    ];
    const csv = [headers.join(','), ...rows, ...meta].join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `حساب_${party.partyName}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 bg-[#2B2B2B]/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex items-center justify-between p-5 border-b border-[#F0EBE3] shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[#F3EADF] rounded-lg">
              <Scale size={18} className="text-[#A87F50]" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#2B2B2B]">{party.partyName}</h2>
              <p className="text-xs text-[#6E6E6E]">كشف حساب جارٍ — رصيد تراكمي مقابل حساب الأدمن</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg">
            <X size={20} />
          </button>
        </div>

        {/* filters */}
        <div className="p-5 border-b border-[#F0EBE3] shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1">من تاريخ</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="lux-input w-full" />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1">إلى تاريخ</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="lux-input w-full" />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleExport}
              disabled={!ledger || ledger.lines.length === 0}
              className="flex items-center justify-center gap-2 w-full px-4 py-2 rounded-xl border border-[#E5D5C0] text-sm text-[#6E4B27] hover:bg-[#F3EADF] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download size={15} /> تصدير
            </button>
          </div>
        </div>

        {/* body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[#6E6E6E]">
              <Loader2 size={20} className="animate-spin" /> جارٍ التحميل…
            </div>
          ) : error ? (
            <div className="m-5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{error}</div>
          ) : !ledger ? (
            <div className="py-16 text-center text-[#6E6E6E]">لا توجد بيانات</div>
          ) : (
            <>
              {/* summary bar */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-5">
                <div className="lux-card p-3">
                  <p className="text-xs text-[#6E6E6E]">الرصيد الافتتاحي</p>
                  <p className="text-lg font-bold text-[#2B2B2B]">{money(ledger.openingBalance)}</p>
                </div>
                <div className="lux-card p-3">
                  <p className="text-xs text-[#6E6E6E]">عدد الحركات</p>
                  <p className="text-lg font-bold text-[#2B2B2B]">{fmt.number(ledger.summary.entryCount)}</p>
                </div>
                <div className="lux-card p-3">
                  <p className="text-xs text-[#6E6E6E]">المصاريف الإدارية</p>
                  <p className="text-lg font-bold text-[#A87F50]">{money(summaryAdminFees)}</p>
                </div>
                <div className="bg-gradient-to-l from-[#C49A6C] to-[#DBB38A] rounded-xl p-3 text-white">
                  <p className="text-xs text-white/80">الرصيد الختامي</p>
                  <p className="text-lg font-bold">{money(ledger.closingBalance)}</p>
                </div>
              </div>

              {/* ledger table */}
              <div className="px-5 pb-5">
                <div className="lux-card overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[#FAF7F2] border-b border-[#F0EBE3]">
                        <tr className="text-[#6E6E6E]">
                          <th className="text-start px-4 py-2.5 text-xs font-semibold">التاريخ</th>
                          <th className="text-start px-4 py-2.5 text-xs font-semibold">النوع</th>
                          <th className="text-start px-4 py-2.5 text-xs font-semibold">الوصف</th>
                          <th className="text-end px-4 py-2.5 text-xs font-semibold">الحركة</th>
                          <th className="text-end px-4 py-2.5 text-xs font-semibold">الرصيد</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0EBE3]">
                        <tr className="bg-[#FBF8F3]">
                          <td className="px-4 py-2.5 text-[#6E6E6E]" colSpan={3}>رصيد ما قبل الفترة</td>
                          <td className="px-4 py-2.5 text-end text-[#6E6E6E]">—</td>
                          <td className="px-4 py-2.5 text-end font-semibold text-[#2B2B2B]">
                            {money(ledger.openingBalance)}
                          </td>
                        </tr>
                        {ledger.lines.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-[#6E6E6E]">
                              لا توجد حركات في هذه الفترة
                            </td>
                          </tr>
                        ) : (
                          ledger.lines.map((l) => (
                            <tr key={l.id} className="hover:bg-[#FAF7F2]">
                              <td className="px-4 py-2.5 text-[#6E6E6E] whitespace-nowrap">{fmt.dateShort(l.date)}</td>
                              <td className="px-4 py-2.5">
                                <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[#F3EADF] text-[#A87F50]">
                                  {TYPE_LABEL[l.type]}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-[#2B2B2B]">{l.description}</td>
                              <td
                                className={`px-4 py-2.5 text-end font-semibold whitespace-nowrap ${
                                  l.delta >= 0 ? 'text-emerald-600' : 'text-red-600'
                                }`}
                              >
                                {l.delta >= 0 ? '+' : '−'}
                                {fmt.number(Math.abs(l.delta))}
                              </td>
                              <td className="px-4 py-2.5 text-end font-semibold text-[#2B2B2B] whitespace-nowrap">
                                {fmt.number(l.balance)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
