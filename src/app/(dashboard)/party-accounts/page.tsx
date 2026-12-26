'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Scale,
  Download,
  RotateCcw,
  Info,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  ArrowUpRight,
  ArrowDownRight,
  Receipt,
  Loader2,
} from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PageHero from '@/components/ui/PageHero';
import StatCard from '@/components/ui/StatCard';
import PartyLedgerModal from '@/components/finance/PartyLedgerModal';
import {
  tableHeadCls,
  tableCellCls,
  metaCls,
  badgeCls,
  labelCls,
  buttonCls,
  emptyStateCls,
} from '@/components/ui/typography';
import type { PartyType, PartyAccount, PartyAccountsResult } from '@/types';

type SortKey = 'partyName' | 'partyType' | 'credit' | 'debit' | 'net' | 'entryCount';
type SortDir = 'asc' | 'desc';

const PARTY_TYPE_LABEL: Record<PartyType, string> = {
  owner: 'مالك',
  company: 'شركة',
  vendor: 'مورّد',
  guest: 'ضيف',
  staff: 'موظف',
  unassigned: 'غير محدد',
};

function PartyAccountsPageContent() {
  const fmt = useFormat();

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [partyTypeFilter, setPartyTypeFilter] = useState<PartyType | 'all'>('all');
  const [search, setSearch] = useState('');

  const [data, setData] = useState<PartyAccountsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedParty, setSelectedParty] = useState<PartyAccount | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.set('from', dateFrom);
      if (dateTo) params.set('to', dateTo);
      const qs = params.toString();
      const res = await fetch(`/api/finance/party-accounts${qs ? `?${qs}` : ''}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        throw new Error(body?.error ?? `فشل التحميل (${res.status})`);
      }
      setData(body.data as PartyAccountsResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الحسابات الجارية');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  const [sortKey, setSortKey] = useState<SortKey>('net');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const filteredParties = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.parties.filter((p) => {
      if (partyTypeFilter !== 'all' && p.partyType !== partyTypeFilter) return false;
      if (q && !p.partyName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, partyTypeFilter, search]);

  const sortedParties = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    const arr = [...filteredParties];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'partyName':
          cmp = a.partyName.localeCompare(b.partyName, 'ar');
          break;
        case 'partyType':
          cmp = PARTY_TYPE_LABEL[a.partyType].localeCompare(PARTY_TYPE_LABEL[b.partyType], 'ar');
          break;
        case 'credit':
          cmp = a.credit - b.credit;
          break;
        case 'debit':
          cmp = a.debit - b.debit;
          break;
        case 'net':
          cmp = a.net - b.net;
          break;
        case 'entryCount':
          cmp = a.entryCount - b.entryCount;
          break;
      }
      return cmp * dir;
    });
    return arr;
  }, [filteredParties, sortKey, sortDir]);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(
    sortedParties,
    12,
  );

  // Totals reflect the FILTERED set, matching /financial's convention of
  // summarising what's currently visible rather than the unfiltered server total.
  const totals = useMemo(
    () => ({
      totalCredit: filteredParties.reduce((s, p) => s + p.credit, 0), // له — الأدمن مدين للأطراف
      totalDebit: filteredParties.reduce((s, p) => s + p.debit, 0), // عليه — الأطراف مدينة للأدمن
      net: filteredParties.reduce((s, p) => s + p.net, 0),
      totalAdminFees: filteredParties.reduce((s, p) => s + p.adminFees, 0),
    }),
    [filteredParties],
  );

  const hasActiveFilters =
    partyTypeFilter !== 'all' || dateFrom !== '' || dateTo !== '' || search !== '';

  function resetFilters() {
    setPartyTypeFilter('all');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setPage(1);
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'partyName' || key === 'partyType' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  const sortIcon = (column: SortKey) => {
    if (sortKey !== column) return <ChevronsUpDown size={13} className="text-gray-300" />;
    return sortDir === 'asc' ? (
      <ChevronUp size={13} className="text-[#C49A6C]" />
    ) : (
      <ChevronDown size={13} className="text-[#C49A6C]" />
    );
  };

  function handleExportCSV() {
    const escape = (val: string | number) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = ['الطرف', 'النوع', 'له', 'عليه', 'الصافي', 'المصاريف الإدارية', 'عدد المعاملات'];
    const rows = sortedParties.map((p) =>
      [p.partyName, PARTY_TYPE_LABEL[p.partyType], p.credit, p.debit, p.net, p.adminFees, p.entryCount]
        .map(escape)
        .join(','),
    );

    const summary = [
      '',
      ['', '', '', '', 'إجمالي المستحق لنا', totals.totalDebit].map(escape).join(','),
      ['', '', '', '', 'إجمالي المستحق علينا', totals.totalCredit].map(escape).join(','),
      ['', '', '', '', 'الصافي', totals.net].map(escape).join(','),
      ['', '', '', '', 'إجمالي المصاريف الإدارية', totals.totalAdminFees].map(escape).join(','),
    ];

    const csv = [headers.join(','), ...rows, ...summary].join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `الحسابات_الجارية_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const thBtn = `flex items-center gap-1 ${tableHeadCls} text-[#6E6E6E] hover:text-[#2B2B2B] transition-colors`;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge="المركز المالي"
        badgeIcon={Scale}
        title="الحسابات الجارية"
        description="من له ومن عليه — رصيد جارٍ لكل طرف مقابل حساب الأدمن"
        actions={
          <button
            onClick={handleExportCSV}
            disabled={sortedParties.length === 0}
            className="lux-btn disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download size={18} />
            <span>تحميل CSV</span>
          </button>
        }
      />

      {selectedParty && (
        <PartyLedgerModal
          party={selectedParty}
          initialFrom={dateFrom}
          initialTo={dateTo}
          onClose={() => setSelectedParty(null)}
        />
      )}

      <div className="flex items-start gap-3 bg-[#F3EADF] border border-[#E5D5C0] rounded-xl px-4 py-3">
        <Info size={18} className="text-[#A87F50] shrink-0 mt-0.5" />
        <p className="text-sm text-[#6E4B27] leading-relaxed">
          «له» يعني أن الأدمن مدين لهذا الطرف، و«عليه» يعني أن هذا الطرف مدين للأدمن. الصافي = له − عليه.
          المصاريف الإدارية معروضة للاطلاع فقط ولا تدخل ضمن حساب الصافي — راجع «التقارير المالية» لإجمالي دخل الشركة منها.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="إجمالي المستحق لنا"
          value={`${fmt.money(totals.totalDebit)}`}
          icon={ArrowDownRight}
          tone="success"
          solidRule
          hint="مستحقات من الأطراف للأدمن"
        />
        <StatCard
          label="إجمالي المستحق علينا"
          value={`${fmt.money(totals.totalCredit)}`}
          icon={ArrowUpRight}
          tone="danger"
          solidRule
          hint="مستحقات من الأدمن للأطراف"
        />
        <StatCard
          label="الصافي"
          value={`${fmt.money(Math.abs(totals.net))}`}
          icon={Scale}
          tone={totals.net > 0 ? 'danger' : totals.net < 0 ? 'success' : 'gold'}
          solidRule
          hint={totals.net > 0 ? 'صافي مستحق علينا' : totals.net < 0 ? 'صافي مستحق لنا' : 'متوازن'}
        />
        <StatCard
          label="إجمالي المصاريف الإدارية"
          value={`${fmt.money(totals.totalAdminFees)}`}
          icon={Receipt}
          tone="gold"
          hint="٤٪ على كل حركة"
        />
      </div>

      {/* Filters */}
      <div className="lux-card p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>نوع الطرف</label>
            <select
              value={partyTypeFilter}
              onChange={(e) => { setPartyTypeFilter(e.target.value as PartyType | 'all'); setPage(1); }}
              className="lux-input w-full"
            >
              <option value="all">جميع الأنواع</option>
              <option value="owner">ملّاك</option>
              <option value="company">شركات</option>
              <option value="vendor">موردون</option>
              <option value="guest">ضيوف</option>
              <option value="staff">موظفون</option>
              <option value="unassigned">غير محدد</option>
            </select>
          </div>
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>بحث بالاسم</label>
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="اسم الطرف…"
              className="lux-input w-full"
            />
          </div>
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>من تاريخ</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
              className="lux-input w-full"
            />
          </div>
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>إلى تاريخ</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
              className="lux-input w-full"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={resetFilters}
            disabled={!hasActiveFilters}
            className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-[#E5D5C0] ${buttonCls} text-[#6E4B27] hover:bg-[#F3EADF] transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <RotateCcw size={15} />
            إعادة تعيين الفلاتر
          </button>
        </div>
      </div>

      {/* Parties Table */}
      <div className="lux-card overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-[#6E6E6E]">
            <Loader2 size={20} className="animate-spin" /> جارٍ التحميل…
          </div>
        ) : error ? (
          <div className="m-5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">
            {error}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-[#FAF7F2] border-b border-[#F0EBE3]">
                  <tr>
                    <th className="text-start px-5 py-3">
                      <button type="button" className={thBtn} onClick={() => toggleSort('partyName')}>
                        الطرف {sortIcon('partyName')}
                      </button>
                    </th>
                    <th className="text-start px-5 py-3">
                      <button type="button" className={thBtn} onClick={() => toggleSort('partyType')}>
                        النوع {sortIcon('partyType')}
                      </button>
                    </th>
                    <th className="text-end px-5 py-3">
                      <button type="button" className={`${thBtn} me-auto`} onClick={() => toggleSort('credit')}>
                        له {sortIcon('credit')}
                      </button>
                    </th>
                    <th className="text-end px-5 py-3">
                      <button type="button" className={`${thBtn} me-auto`} onClick={() => toggleSort('debit')}>
                        عليه {sortIcon('debit')}
                      </button>
                    </th>
                    <th className="text-end px-5 py-3">
                      <button type="button" className={`${thBtn} me-auto`} onClick={() => toggleSort('net')}>
                        الصافي {sortIcon('net')}
                      </button>
                    </th>
                    <th className={`text-end px-5 py-3 ${tableHeadCls} text-[#6E6E6E]`}>المصاريف الإدارية</th>
                    <th className="text-end px-5 py-3">
                      <button type="button" className={`${thBtn} me-auto`} onClick={() => toggleSort('entryCount')}>
                        عدد المعاملات {sortIcon('entryCount')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EBE3]">
                  {pageItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className={`px-5 py-12 text-center ${emptyStateCls}`}>
                        لا توجد أطراف مطابقة للفلاتر المحددة
                      </td>
                    </tr>
                  ) : (
                    pageItems.map((p) => (
                      <tr
                        key={`${p.partyType}:${p.partyId}`}
                        className="hover:bg-[#FAF7F2] transition-colors cursor-pointer"
                        onClick={() => setSelectedParty(p)}
                      >
                        <td className={`px-5 py-4 ${tableCellCls} text-[#2B2B2B]`}>{p.partyName}</td>
                        <td className="px-5 py-4">
                          <span className={`px-2 py-0.5 rounded-full ${badgeCls} bg-[#F3EADF] text-[#A87F50]`}>
                            {PARTY_TYPE_LABEL[p.partyType]}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-end text-sm font-semibold text-emerald-600">
                          {fmt.money(p.credit)}
                        </td>
                        <td className="px-5 py-4 text-end text-sm font-semibold text-red-600">
                          {fmt.money(p.debit)}
                        </td>
                        <td
                          className={`px-5 py-4 text-end text-sm font-bold ${
                            p.net > 0 ? 'text-red-600' : p.net < 0 ? 'text-emerald-600' : 'text-[#6E6E6E]'
                          }`}
                        >
                          {p.net > 0 ? '−' : p.net < 0 ? '+' : ''}
                          {fmt.money(Math.abs(p.net))}
                        </td>
                        <td className={`px-5 py-4 text-end ${tableCellCls} text-[#A87F50]`}>
                          {fmt.money(p.adminFees)}
                        </td>
                        <td className={`px-5 py-4 text-end ${tableCellCls} text-[#6E6E6E]`}>{fmt.number(p.entryCount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="border-t border-[#F0EBE3] px-4 py-3">
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  onChange={setPage}
                  total={total}
                  rangeStart={rangeStart}
                  rangeEnd={rangeEnd}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// Finance is sensitive — only admin and owner may view current accounts
// (matches ROUTE_ACCESS['/party-accounts']). Blocked even via direct URL.
export default function PartyAccountsPage() {
  return (
    <RouteGuard>
      <PartyAccountsPageContent />
    </RouteGuard>
  );
}
