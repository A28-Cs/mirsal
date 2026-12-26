'use client';

import { useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Download,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  Building2,
  Receipt,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Info,
  RotateCcw,
  Plus,
  ArrowLeftRight,
  BookOpen,
} from 'lucide-react';
import { TransactionType } from '@/types';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PageHero from '@/components/ui/PageHero';
import { api } from '@/lib/data/client';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import AdjustmentModal from '@/components/finance/AdjustmentModal';
import TransferModal from '@/components/finance/TransferModal';
import ConsolidatedLedgerModal from '@/components/finance/ConsolidatedLedgerModal';
import {
  tableHeadCls,
  tableCellCls,
  metaCls,
  metricLabelCls,
  metricValueCls,
  badgeCls,
  labelCls,
  emptyStateCls,
  buttonCls,
} from '@/components/ui/typography';

type SortKey = 'type' | 'description' | 'property' | 'date' | 'amount';
type SortDir = 'asc' | 'desc';

function FinancialPageContent() {
  const { transactions, properties, hydrate, currentUser } = useAppStore();
  // Ledger writes (transfer / settlement / adjustment) are admin+operator
  // actions — POST /api/transfers and /api/finance/adjustments both reject
  // an owner, so an owner only reads their statement here and must not see
  // buttons that can only ever 403.
  const canWriteFinance = currentUser?.role === 'admin' || currentUser?.role === 'operator';
  const fmt = useFormat();

  // Finance action modals (adjustments / transfers / consolidated ledger).
  const [showAdjustment, setShowAdjustment] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showLedger, setShowLedger] = useState(false);

  // After a write, re-hydrate the store so the new ledger rows appear.
  const refreshAfterWrite = () => { void hydrate(true); };

  const [filterType, setFilterType] = useState<TransactionType | 'all'>('all');
  const [filterProperty, setFilterProperty] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [amountMin, setAmountMin] = useState<string>('');
  const [amountMax, setAmountMax] = useState<string>('');

  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const propertyName = (id?: string) => properties.find(p => p.id === id)?.nameAr ?? '';

  const typeConfig: Record<TransactionType, { label: string; icon: React.ElementType; color: string; bg: string }> = {
    revenue: { label: 'إيراد', icon: TrendingUp, color: 'text-emerald-600', bg: 'bg-emerald-100' },
    expense: { label: 'مصروف', icon: TrendingDown, color: 'text-red-600', bg: 'bg-red-100' },
    commission: { label: 'عمولة', icon: Receipt, color: 'text-[#A87F50]', bg: 'bg-[#F3EADF]' },
    adjustment: { label: 'تسوية', icon: Receipt, color: 'text-indigo-600', bg: 'bg-indigo-100' },
    corrective_entry: { label: 'قيد تصحيحي', icon: Receipt, color: 'text-amber-600', bg: 'bg-amber-100' },
    settlement: { label: 'تسوية مالك', icon: TrendingDown, color: 'text-sky-600', bg: 'bg-sky-100' },
    transfer: { label: 'تحويل', icon: TrendingUp, color: 'text-slate-600', bg: 'bg-slate-100' },
  };

  // ---- filtering ----
  const filteredTransactions = useMemo(() => {
    const min = amountMin.trim() === '' ? null : Number(amountMin);
    const max = amountMax.trim() === '' ? null : Number(amountMax);

    return transactions.filter(t => {
      if (filterType !== 'all' && t.type !== filterType) return false;
      if (filterProperty !== 'all' && t.propertyId !== filterProperty) return false;
      if (dateFrom && t.date < dateFrom) return false;
      if (dateTo && t.date > dateTo) return false;
      if (min !== null && !Number.isNaN(min) && t.amount < min) return false;
      if (max !== null && !Number.isNaN(max) && t.amount > max) return false;
      return true;
    });
  }, [transactions, filterType, filterProperty, dateFrom, dateTo, amountMin, amountMax]);

  // ---- sorting ----
  const sortedTransactions = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    const arr = [...filteredTransactions];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'type':
          cmp = typeConfig[a.type].label.localeCompare(typeConfig[b.type].label, 'ar');
          break;
        case 'description':
          cmp = (a.description ?? '').localeCompare(b.description ?? '', 'ar');
          break;
        case 'property':
          cmp = propertyName(a.propertyId).localeCompare(propertyName(b.propertyId), 'ar');
          break;
        case 'date':
          cmp = a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
          break;
        case 'amount':
          cmp = a.amount - b.amount;
          break;
      }
      return cmp * dir;
    });
    return arr;
    // propertyName/typeConfig are stable within a render and derived from
    // `properties`, which does not change the sort semantics here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredTransactions, sortKey, sortDir]);

  // ---- pagination ----
  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(
    sortedTransactions,
    12,
  );

  // Summaries are based on the *filtered* set so they reflect the current view.
  const totalRevenue = filteredTransactions.filter(t => t.type === 'revenue').reduce((s, t) => s + t.amount, 0);
  const totalExpenses = filteredTransactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const totalCommissions = filteredTransactions.filter(t => t.type === 'commission').reduce((s, t) => s + t.amount, 0);
  const netProfit = totalRevenue - totalExpenses - totalCommissions;
  // Administrative fee income (المصاريف الإدارية) — reported separately; it
  // never enters netProfit here (see lib/finance/party-accounts.ts header —
  // the fee doesn't move a party's balance, but it IS company income).
  const totalAdminFees = filteredTransactions.reduce((s, t) => s + (t.adminFee ?? 0), 0);

  // الأداء المالي الشهري — last 7 months, revenue vs. (expenses + commissions),
  // built from the filtered transaction set (reference: dashboard.reports.tsx
  // chart, adapted to our real ledger instead of static mock months).
  const monthlyChart = useMemo(() => {
    const months: { key: string; label: string; income: number; expense: number }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        label: fmt.with(d, { month: 'long' }),
        income: 0,
        expense: 0,
      });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));
    filteredTransactions.forEach((t) => {
      const key = t.date.slice(0, 7);
      const bucket = byKey.get(key);
      if (!bucket) return;
      if (t.type === 'revenue') bucket.income += t.amount;
      else if (t.type === 'expense' || t.type === 'commission') bucket.expense += t.amount;
    });
    return months;
  }, [filteredTransactions]);
  const maxMonthly = Math.max(1, ...monthlyChart.map((m) => Math.max(m.income, m.expense)));

  // مصادر الإيرادات — revenue transactions grouped by category (reference:
  // dashboard.reports.tsx's revenue-source progress bars).
  const revenueByCategory = useMemo(() => {
    const totals = new Map<string, number>();
    filteredTransactions
      .filter((t) => t.type === 'revenue')
      .forEach((t) => {
        const key = t.category || 'أخرى';
        totals.set(key, (totals.get(key) ?? 0) + t.amount);
      });
    const sum = Array.from(totals.values()).reduce((a, b) => a + b, 0) || 1;
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, amount]) => ({ name, amount, pct: Math.round((amount / sum) * 100) }));
  }, [filteredTransactions]);

  const hasActiveFilters =
    filterType !== 'all' ||
    filterProperty !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    amountMin !== '' ||
    amountMax !== '';

  function resetFilters() {
    setFilterType('all');
    setFilterProperty('all');
    setDateFrom('');
    setDateTo('');
    setAmountMin('');
    setAmountMax('');
    setPage(1);
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      // sensible defaults: text asc, date/amount desc
      setSortDir(key === 'date' || key === 'amount' ? 'desc' : 'asc');
    }
    setPage(1);
  }

  const sortIcon = (column: SortKey) => {
    if (sortKey !== column) return <ChevronsUpDown size={13} className="text-gray-300" />;
    return sortDir === 'asc'
      ? <ChevronUp size={13} className="text-[#C49A6C]" />
      : <ChevronDown size={13} className="text-[#C49A6C]" />;
  };

  function handleExportCSV() {
    const escape = (val: string | number) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = ['النوع', 'الوصف', 'الفئة', 'العقار', 'التاريخ', 'المبلغ (ر.س)'];
    // Export the full filtered+sorted set (not just the current page).
    const rows = sortedTransactions.map(t => {
      return [
        typeConfig[t.type].label,
        t.description,
        t.category ?? '',
        propertyName(t.propertyId),
        t.date,
        t.amount,
      ].map(escape).join(',');
    });

    const summary = [
      '',
      ['', '', '', '', 'إجمالي الإيرادات', totalRevenue].map(escape).join(','),
      ['', '', '', '', 'إجمالي المصروفات', totalExpenses].map(escape).join(','),
      ['', '', '', '', 'إجمالي العمولات', totalCommissions].map(escape).join(','),
      ['', '', '', '', 'المصاريف الإدارية', totalAdminFees].map(escape).join(','),
      ['', '', '', '', 'صافي الربح', netProfit].map(escape).join(','),
    ];

    const csv = [headers.join(','), ...rows, ...summary].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `كشف_الحساب_${new Date().toISOString().slice(0, 10)}.csv`;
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
        badgeIcon={Receipt}
        title="التقارير المالية"
        description="نظرة تفصيلية على الإيرادات والمصروفات والعمولات وصافي الربح"
        actions={
          /* Hero carries the one primary CTA only — like every other page.
             The three finance operations live in the action bar below: four
             full-size buttons here used to wrap into a ragged second row and
             squeeze the title column. */
          <button
            onClick={handleExportCSV}
            disabled={sortedTransactions.length === 0}
            className="lux-btn w-full justify-center sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download size={18} />
            <span>تحميل كشف الحساب</span>
          </button>
        }
      />

      {/* Finance action modals */}
      {showAdjustment && (
        <AdjustmentModal onClose={() => setShowAdjustment(false)} onSaved={refreshAfterWrite} />
      )}
      {showTransfer && (
        <TransferModal onClose={() => setShowTransfer(false)} onSaved={refreshAfterWrite} />
      )}
      {showLedger && (
        <ConsolidatedLedgerModal onClose={() => setShowLedger(false)} />
      )}

      {/* Finance operations — secondary actions, kept out of the hero so the
          title column keeps its width at every breakpoint. The ledger is a
          READ (an owner gets their own statement — getOwnerLedger), so it
          stays for everyone; the write actions (transfer/settlement/
          adjustment) are hidden from owners — the API rejects them anyway
          (transfers/adjustments are admin+operator). */}
      <div className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
        <span className="text-sm font-semibold text-foreground">عمليات مالية</span>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setShowLedger(true)} className="lux-btn-outline">
            <BookOpen size={18} />
            <span>دفتر الحسابات الموحّد</span>
          </button>
          {canWriteFinance && (
            <>
              <button onClick={() => setShowTransfer(true)} className="lux-btn-outline">
                <ArrowLeftRight size={18} />
                <span>تحويل / تسوية مالك</span>
              </button>
              <button onClick={() => setShowAdjustment(true)} className="lux-btn-outline">
                <Plus size={18} />
                <span>تسوية جديدة</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Account-statement guidance */}
      <div className="flex items-start gap-3 bg-[#F3EADF] border border-[#E5D5C0] rounded-xl px-4 py-3">
        <Info size={18} className="text-[#A87F50] shrink-0 mt-0.5" />
        <p className="text-sm text-[#6E4B27] leading-relaxed">
          يعرض «كشف الحساب» جميع الحركات المطابقة للفلاتر الحالية. حدّد الفترة الزمنية والعقار
          ونطاق المبلغ ثم اضغط «تحميل كشف الحساب» لتصدير ملف Excel/CSV يتضمن تفاصيل الحركات
          وإجمالي الإيرادات والمصروفات والعمولات وصافي الربح. تنعكس بطاقات الملخص أعلاه على
          النتائج المفلترة فقط.
        </p>
      </div>

      {/* Summary Cards — reference style: solid tone rule on top + icon chip */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard
          label="إجمالي الإيرادات"
          value={`${fmt.money(totalRevenue)}`}
          icon={ArrowUpRight}
          tone="success"
          solidRule
          hint="ضمن الفلاتر الحالية"
        />
        <StatCard
          label="إجمالي المصروفات"
          value={`${fmt.money(totalExpenses)}`}
          icon={ArrowDownRight}
          tone="danger"
          solidRule
          hint="ضمن الفلاتر الحالية"
        />
        <StatCard
          label="إجمالي العمولات"
          value={`${fmt.money(totalCommissions)}`}
          icon={Receipt}
          tone="gold"
          hint="عمولات المنصات والتشغيل"
        />
        <StatCard
          label="المصاريف الإدارية"
          value={`${fmt.money(totalAdminFees)}`}
          icon={Receipt}
          tone="gold"
          hint="٤٪ على كل حركة"
        />
        <StatCard
          label="صافي الربح"
          value={`${fmt.money(netProfit)}`}
          icon={DollarSign}
          tone={netProfit >= 0 ? 'success' : 'danger'}
          solidRule
          hint={netProfit >= 0 ? 'الإيرادات − المصروفات' : 'عجز تشغيلي'}
        />
      </div>

      {/* Chart + revenue breakdown (reference: dashboard.reports.tsx) */}
      <div className="grid gap-6 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="الأداء المالي الشهري"
          description="مقارنة الإيرادات مقابل المصروفات"
          actions={
            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <span className="text-muted-foreground">إيرادات</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                <span className="text-muted-foreground">مصروفات</span>
              </span>
            </div>
          }
        >
          <div className="flex h-56 items-end justify-between gap-2 sm:gap-4">
            {monthlyChart.map((d) => (
              <div key={d.key} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex h-44 w-full items-end justify-center gap-1.5">
                  <div
                    className="w-1/2 rounded-t-md bg-gradient-to-t from-emerald-500/70 to-emerald-500 transition-all hover:opacity-90"
                    style={{ height: `${(d.income / maxMonthly) * 100}%` }}
                    title={`إيرادات: ${fmt.money(d.income)}`}
                  />
                  <div
                    className="w-1/2 rounded-t-md bg-gradient-to-t from-red-500/70 to-red-500 transition-all hover:opacity-90"
                    style={{ height: `${(d.expense / maxMonthly) * 100}%` }}
                    title={`مصروفات: ${fmt.money(d.expense)}`}
                  />
                </div>
                <span className={metaCls}>{d.label}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="مصادر الإيرادات" description="توزيع النسب حسب الفئة">
          {revenueByCategory.length === 0 ? (
            <p className={`${emptyStateCls} text-center py-6`}>لا توجد إيرادات ضمن الفلاتر الحالية</p>
          ) : (
            <div className="space-y-5">
              {revenueByCategory.map((c) => (
                <div key={c.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-foreground">{c.name}</span>
                    <span className={metaCls}>{fmt.money(c.amount)}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-2 flex-1 rounded-full bg-emerald-100 overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${c.pct}%` }} />
                    </div>
                    <span className={`w-10 text-end ${badgeCls} text-emerald-600`}>{fmt.number(c.pct)}٪</span>
                  </div>
                </div>
              ))}
              <div className="mt-4 rounded-lg border border-viora-line bg-viora-gold-soft/25 p-3">
                <p className={metricLabelCls}>صافي الهامش التشغيلي</p>
                <p className={`mt-1 ${metricValueCls} text-viora-gold`}>
                  {fmt.number(totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0)}٪
                </p>
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Filters */}
      <div className="lux-card p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>النوع</label>
            <select
              value={filterType}
              onChange={(e) => { setFilterType(e.target.value as TransactionType | 'all'); setPage(1); }}
              className="lux-input w-full"
            >
              <option value="all">جميع الأنواع</option>
              <option value="revenue">إيرادات</option>
              <option value="expense">مصروفات</option>
              <option value="commission">عمولات</option>
              <option value="adjustment">تسويات</option>
              <option value="corrective_entry">قيود تصحيحية</option>
              <option value="settlement">تسويات مالك</option>
              <option value="transfer">تحويلات</option>
            </select>
          </div>
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>العقار</label>
            <select
              value={filterProperty}
              onChange={(e) => { setFilterProperty(e.target.value); setPage(1); }}
              className="lux-input w-full"
            >
              <option value="all">جميع العقارات</option>
              {properties.map(p => (
                <option key={p.id} value={p.id}>{p.nameAr}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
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
          <div className="grid grid-cols-2 gap-2 lg:col-span-2">
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>أقل مبلغ (ر.س)</label>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="0"
                value={amountMin}
                onChange={(e) => { setAmountMin(e.target.value); setPage(1); }}
                className="lux-input w-full"
              />
            </div>
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1`}>أعلى مبلغ (ر.س)</label>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="∞"
                value={amountMax}
                onChange={(e) => { setAmountMax(e.target.value); setPage(1); }}
                className="lux-input w-full"
              />
            </div>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasActiveFilters}
              className={`flex items-center justify-center gap-2 w-full px-4 py-2 rounded-xl border border-[#E5D5C0] ${buttonCls} text-[#6E4B27] hover:bg-[#F3EADF] transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <RotateCcw size={15} />
              إعادة تعيين الفلاتر
            </button>
          </div>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="lux-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-[#FAF7F2] border-b border-[#F0EBE3]">
              <tr>
                <th className="text-start px-5 py-3">
                  <button type="button" className={thBtn} onClick={() => toggleSort('type')}>
                    النوع {sortIcon('type')}
                  </button>
                </th>
                <th className="text-start px-5 py-3">
                  <button type="button" className={thBtn} onClick={() => toggleSort('description')}>
                    الوصف {sortIcon('description')}
                  </button>
                </th>
                <th className="text-start px-5 py-3">
                  <button type="button" className={thBtn} onClick={() => toggleSort('property')}>
                    العقار {sortIcon('property')}
                  </button>
                </th>
                <th className="text-start px-5 py-3">
                  <button type="button" className={thBtn} onClick={() => toggleSort('date')}>
                    التاريخ {sortIcon('date')}
                  </button>
                </th>
                <th className="text-end px-5 py-3">
                  <button type="button" className={`${thBtn} me-auto`} onClick={() => toggleSort('amount')}>
                    المبلغ {sortIcon('amount')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EBE3]">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`px-5 py-12 text-center ${emptyStateCls}`}>
                    لا توجد حركات مطابقة للفلاتر المحددة
                  </td>
                </tr>
              ) : (
                pageItems.map(transaction => {
                  const config = typeConfig[transaction.type];
                  const property = properties.find(p => p.id === transaction.propertyId);
                  return (
                    <tr key={transaction.id} className="hover:bg-[#FAF7F2] transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className={`p-1.5 rounded-lg ${config.bg}`}>
                            <config.icon size={14} className={config.color} />
                          </div>
                          <span className={`px-2 py-0.5 rounded-full ${badgeCls} ${config.bg} ${config.color}`}>
                            {config.label}
                          </span>
                        </div>
                      </td>
                      <td className={`px-5 py-4 ${tableCellCls} text-[#2B2B2B]`}>{transaction.description}</td>
                      <td className="px-5 py-4">
                        <span className={`${tableCellCls} text-[#6E6E6E] flex items-center gap-1`}>
                          <Building2 size={14} className="text-[#C49A6C]" />
                          {property?.nameAr}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`${tableCellCls} text-[#6E6E6E] flex items-center gap-1`}>
                          <Calendar size={14} className="text-[#C49A6C]" />
                          {fmt.dateShort(transaction.date)}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-end">
                        <span className={`text-sm font-bold ${
                          transaction.type === 'revenue' ? 'text-emerald-600' : 'text-red-600'
                        }`}>
                          {transaction.type === 'revenue' ? '+' : '-'}{fmt.money(transaction.amount)}
                        </span>
                      </td>
                    </tr>
                  );
                })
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
      </div>
    </div>
  );
}

// Financial data is sensitive (revenue, costs, profit) — only managers and
// owners may view it. The guard blocks the page even via direct URL access.
export default function FinancialPage() {
  return (
    <RouteGuard>
      <FinancialPageContent />
    </RouteGuard>
  );
}
