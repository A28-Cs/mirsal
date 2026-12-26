'use client';

// /reports — Reports & Analytics workspace (redesign).
//
// Visual/UX rebuild of the previous single-scroll page, on the same
// architectural pattern the tasks and locks redesigns established: a scoped
// warm theme (.reports-theme, aliased to the locks/store palette), an
// edge-to-edge header, a pure derive layer (lib/reports/analytics.ts), one
// card shell for every block (ReportSection), skeleton loading, and honest
// empty states.
//
// What is deliberately unchanged: RouteGuard + route-permissions.ts still
// gate the route, every number still comes from the same store slices
// (transactions, bookings, units, properties, tasks, dashboardStats), the
// owner statement (buildOwnerStatement + PDF/CSV + recompute) and the
// maintenance report (buildMaintenanceReport with date/property/unit/status)
// keep their exact logic inside their own panels, and the summary CSV
// export still produces the same rows (plus the period and its baseline).
//
// What changed in behaviour, on purpose: the period control now FILTERS.
// Before, «هذا الشهر / هذا الربع / هذه السنة» only renamed the CSV file while
// every KPI stayed an all-time total. Now the overview is computed inside a
// calendar-aligned window, with the equally long previous window as the
// comparison baseline; «كل الفترات» restores the old all-time view.

import { useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import RouteGuard from '@/components/layout/RouteGuard';
import { pageSubtitleCls, pageTitleSmCls } from '@/components/ui/typography';
import {
  bookingsIn,
  buildInsights,
  channelMix,
  periodWindow,
  rankProperties,
  revenueTrend,
  summarizeFinancials,
  transactionsIn,
  unitStatusMix,
  type ReportPeriod,
} from '@/lib/reports/analytics';
import { buildMaintenanceReport } from '@/lib/reports/maintenance-report';
import ReportKpiCards from '@/components/reports/ReportKpiCards';
import RevenueTrendChart from '@/components/reports/RevenueTrendChart';
import ChannelMixCard, { SOURCE_LABEL } from '@/components/reports/ChannelMixCard';
import UnitStatusDonut from '@/components/reports/UnitStatusDonut';
import PropertyPerformanceTable from '@/components/reports/PropertyPerformanceTable';
import InsightsPanel from '@/components/reports/InsightsPanel';
import OwnerStatementPanel from '@/components/reports/OwnerStatementPanel';
import MaintenanceReportPanel from '@/components/reports/MaintenanceReportPanel';
import ReportsSkeleton from '@/components/reports/ReportsSkeleton';
import { reportButtonCls } from '@/components/reports/report-ui';
import { BarChart3, CalendarRange, Download, LayoutDashboard, Loader2, UserCircle, Wrench, type LucideIcon } from 'lucide-react';

type ReportTab = 'overview' | 'owners' | 'maintenance';

const TABS: { key: ReportTab; label: string; icon: LucideIcon }[] = [
  { key: 'overview', label: 'نظرة عامة', icon: LayoutDashboard },
  { key: 'owners', label: 'تقارير الملاك', icon: UserCircle },
  { key: 'maintenance', label: 'بلاغات الصيانة', icon: Wrench },
];

const PERIODS: { key: ReportPeriod; label: string }[] = [
  { key: 'month', label: 'هذا الشهر' },
  { key: 'quarter', label: 'هذا الربع' },
  { key: 'year', label: 'هذه السنة' },
  { key: 'all', label: 'كل الفترات' },
];

function ReportsPageContent() {
  const hydrated = useAppStore((s) => s.hydrated);
  const transactions = useAppStore((s) => s.transactions);
  const bookings = useAppStore((s) => s.bookings);
  const units = useAppStore((s) => s.units);
  const properties = useAppStore((s) => s.properties);
  const tasks = useAppStore((s) => s.tasks);
  const dashboardStats = useAppStore((s) => s.dashboardStats);
  const fmt = useFormat();

  const [tab, setTab] = useState<ReportTab>('overview');
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [exporting, setExporting] = useState(false);

  // ---- derive pipeline (all pure, all memoised on the store slices) ----
  const win = useMemo(() => periodWindow(period), [period]);
  const curTx = useMemo(() => transactionsIn(transactions, win.from, win.to), [transactions, win]);
  const curBk = useMemo(() => bookingsIn(bookings, win.from, win.to), [bookings, win]);
  const prevTx = useMemo(
    () => (win.previous ? transactionsIn(transactions, win.previous.from, win.previous.to) : null),
    [transactions, win],
  );
  const prevBk = useMemo(
    () => (win.previous ? bookingsIn(bookings, win.previous.from, win.previous.to) : null),
    [bookings, win],
  );
  const totals = useMemo(() => summarizeFinancials(curTx, curBk), [curTx, curBk]);
  const previous = useMemo(() => (prevTx && prevBk ? summarizeFinancials(prevTx, prevBk) : null), [prevTx, prevBk]);
  const hasComparison = win.previous !== null;
  const trend = useMemo(() => revenueTrend(transactions, period, win), [transactions, period, win]);
  const channels = useMemo(() => channelMix(curBk), [curBk]);
  const unitStatus = useMemo(() => unitStatusMix(units), [units]);
  const ranked = useMemo(() => rankProperties(properties, units, curTx, prevTx, curBk), [properties, units, curTx, prevTx, curBk]);
  const occupancy = dashboardStats?.occupancyRate ?? 0;

  const insights = useMemo(
    () =>
      buildInsights({
        totals,
        previous,
        properties: ranked,
        channels,
        unitStatus,
        tasks,
        fmt: {
          money: (n) => fmt.money(Math.round(n)),
          number: (n) => fmt.number(n),
          percent: (n) => `${fmt.number(n, { maximumFractionDigits: 1 })}%`,
        },
        labels: { source: (s) => SOURCE_LABEL[s] ?? s },
      }),
    [totals, previous, ranked, channels, unitStatus, tasks, fmt],
  );

  const periodLabel = PERIODS.find((p) => p.key === period)?.label ?? '';
  const windowText =
    period === 'all'
      ? 'كل البيانات المسجلة'
      : `${fmt.date(win.from)} – ${fmt.date(win.to - 1)}`;

  // Summary CSV — same rows as before, now for the selected window, plus the
  // previous-window baseline when one exists. The maintenance block keeps
  // the all-tasks totals the old export had (the tab's own filters are a
  // separate, interactive view).
  function exportCSV() {
    setExporting(true);
    try {
      const m = buildMaintenanceReport(tasks).summary;
      const rows: (string | number)[][] = [
        ['التقرير', 'القيمة', hasComparison ? 'الفترة السابقة' : ''],
        ['الفترة', periodLabel, ''],
        ['إجمالي الإيرادات', totals.revenue, previous?.revenue ?? ''],
        ['إجمالي المصروفات', totals.expenses, previous?.expenses ?? ''],
        ['إجمالي العمولات', totals.commissions, previous?.commissions ?? ''],
        ['صافي الربح', totals.net, previous?.net ?? ''],
        ['نسبة الإشغال %', occupancy, ''],
        ['عدد الحجوزات', totals.bookings, previous?.bookings ?? ''],
        ['— أداء العقارات —', '', ''],
        ...ranked.map((p) => [p.name, p.revenue, p.change === null ? '' : `${p.change.toFixed(1)}%`]),
        ['— بلاغات الصيانة —', '', ''],
        ['إجمالي بلاغات الصيانة', m.total, ''],
        ['بلاغات مفتوحة', m.open, ''],
        ['إصلاحات مكتملة', m.completed, ''],
        ['قيد التنفيذ', m.inProgress, ''],
        ['قيد الانتظار', m.pending, ''],
        ['متوسط زمن الاستجابة (ساعة)', m.avgResponseHours ?? '', ''],
        ['متوسط زمن الإصلاح (ساعة)', m.avgResolutionHours ?? '', ''],
        ['إجمالي تكلفة الإصلاح', m.totalCost, ''],
      ];
      const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `viora-report-${period}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      // Keep the spinner visible long enough to register as feedback.
      setTimeout(() => setExporting(false), 600);
    }
  }

  if (!hydrated) {
    return (
      <div className="reports-theme -m-4 min-h-screen bg-background lg:-m-6">
        <ReportsSkeleton />
      </div>
    );
  }

  return (
    // Negative margins cancel the dashboard shell's content padding so the
    // header spans edge-to-edge, same as the tasks/locks redesigns.
    <div className="reports-theme -m-4 min-h-screen bg-background lg:-m-6">
      <header className="border-b border-border/60 bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 pt-6 lg:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md shadow-primary/25">
              <BarChart3 className="size-5" />
            </div>
            <div>
              <h1 className={pageTitleSmCls}>التقارير والتحليل</h1>
              <p className={`mt-0.5 ${pageSubtitleCls}`}>نظرة تحليلية على الأداء المالي والتشغيلي، مع مقارنة بالفترة السابقة.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={exportCSV} disabled={exporting} className={reportButtonCls} aria-busy={exporting}>
              {exporting ? <Loader2 className="animate-spin" /> : <Download />}
              {exporting ? 'جارٍ التصدير…' : 'تصدير التقرير'}
            </button>
          </div>
        </div>

        {/* Report navigation */}
        <nav className="mx-auto mt-4 max-w-7xl px-4 lg:px-6" aria-label="أنواع التقارير">
          <div className="-mb-px flex gap-1 overflow-x-auto">
            {TABS.map((t) => {
              const active = tab === t.key;
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
                  }`}
                >
                  <Icon className="size-4" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 lg:px-6">
        {tab === 'overview' && (
          <>
            {/* Period control */}
            <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2 text-sm">
                <CalendarRange className="size-4 text-primary" />
                <span className="font-medium text-foreground">الفترة</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">· {windowText}</span>
              </div>
              <div className="flex w-full rounded-full bg-muted p-1 sm:w-auto" role="tablist" aria-label="الفترة الزمنية">
                {PERIODS.map((p) => {
                  const active = p.key === period;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPeriod(p.key)}
                      className={`flex-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-none sm:px-4 ${
                        active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <ReportKpiCards totals={totals} previous={previous} occupancy={occupancy} unitsCount={units.length} hasComparison={hasComparison} />

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="min-w-0 lg:col-span-2">
                <RevenueTrendChart points={trend} />
              </div>
              <UnitStatusDonut slices={unitStatus} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="min-w-0 lg:col-span-2">
                <PropertyPerformanceTable rows={ranked} hasComparison={hasComparison} />
              </div>
              <ChannelMixCard channels={channels} />
            </div>

            <InsightsPanel insights={insights} />
          </>
        )}

        {tab === 'owners' && <OwnerStatementPanel />}
        {tab === 'maintenance' && <MaintenanceReportPanel />}
      </main>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <RouteGuard>
      <ReportsPageContent />
    </RouteGuard>
  );
}
