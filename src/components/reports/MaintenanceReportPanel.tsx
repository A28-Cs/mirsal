'use client';

// MaintenanceReportPanel — the maintenance-tickets report (the "بلاغات
// الصيانة" tab). Same canonical query as before: buildMaintenanceReport()
// over the tasks store with date range + property/unit + coarse status —
// nothing in lib/reports/maintenance-report.ts changed. Presentation:
// a filter bar with an active-filter count and reset (collapsible on
// mobile), four KPI tiles, a status breakdown with a segmented bar, a
// fault-type ranking, and the two time averages side by side.

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FilterX, SlidersHorizontal, Timer, Wrench, type LucideIcon } from 'lucide-react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import type { TaskStatus } from '@/types';
import { buildMaintenanceReport, type MaintenanceStatusFilter } from '@/lib/reports/maintenance-report';
import { metricLabelCls } from '../ui/typography';
import ReportSection, { SectionEmpty } from './ReportSection';
import {
  CHART,
  chipCls,
  chipToneCls,
  puckCls,
  puckToneCls,
  reportButtonSmCls,
  reportFieldLabelCls,
  reportInputCls,
  type ReportChipTone,
} from './report-ui';

const MAINT_STATUS_FILTERS: { value: MaintenanceStatusFilter; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'pending', label: 'قيد الانتظار' },
  { value: 'in_progress', label: 'قيد التنفيذ' },
  { value: 'completed', label: 'مكتملة' },
];

const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  new: 'جديدة',
  assigned: 'تم الإسناد',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتملة',
  approved: 'معتمدة',
};

const TASK_STATUS_COLOR: Record<TaskStatus, string> = {
  new: CHART.danger,
  assigned: CHART.amber,
  in_progress: CHART.info,
  completed: CHART.success,
  approved: CHART.gold,
};

const FAULT_LABEL: Record<string, string> = {
  electrical: 'كهرباء',
  plumbing: 'سباكة',
  hvac: 'تكييف',
  structural: 'إنشائي',
  appliance: 'أجهزة',
  other: 'أخرى',
};

function Tile({ icon: Icon, label, value, tone }: { icon: LucideIcon; label: string; value: string; tone: ReportChipTone }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-background/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className={metricLabelCls}>{label}</p>
        <span className={`${puckCls} size-8 rounded-lg ${puckToneCls[tone]}`}>
          <Icon strokeWidth={1.8} />
        </span>
      </div>
      <p className="mt-2 text-xl font-bold leading-none tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export default function MaintenanceReportPanel() {
  const { tasks, properties, units } = useAppStore();
  const fmt = useFormat();
  const hoursLabel = (h: number | null) => (h === null ? '—' : `${fmt.number(h, { maximumFractionDigits: 1 })} ساعة`);

  const [mFrom, setMFrom] = useState('');
  const [mTo, setMTo] = useState('');
  const [mProperty, setMProperty] = useState('');
  const [mUnit, setMUnit] = useState('');
  const [mStatus, setMStatus] = useState<MaintenanceStatusFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const filterUnits = useMemo(() => (mProperty ? units.filter((u) => u.propertyId === mProperty) : units), [units, mProperty]);

  const report = useMemo(
    () =>
      buildMaintenanceReport(tasks, {
        from: mFrom || undefined,
        to: mTo || undefined,
        propertyId: mProperty || undefined,
        unitId: mUnit || undefined,
        status: mStatus,
      }),
    [tasks, mFrom, mTo, mProperty, mUnit, mStatus],
  );
  const s = report.summary;
  const activeCount = [mFrom, mTo, mProperty, mUnit].filter(Boolean).length + (mStatus !== 'all' ? 1 : 0);
  const reset = () => {
    setMFrom('');
    setMTo('');
    setMProperty('');
    setMUnit('');
    setMStatus('all');
  };

  const faults = Object.entries(s.byFault)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const maxFault = Math.max(1, ...faults.map(([, n]) => n));
  const statuses = (Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((st) => ({ st, n: s.byStatus[st] ?? 0 }));
  const statusTotal = Math.max(1, statuses.reduce((a, x) => a + x.n, 0));

  return (
    <ReportSection
      icon={Wrench}
      tone="warning"
      title="تقرير بلاغات الصيانة"
      description="حجم البلاغات، سرعة الاستجابة، وأنواع الأعطال الأكثر تكراراً"
      actions={
        <>
          {activeCount > 0 && (
            <span className={`${chipCls} ${chipToneCls.gold}`}>{`${fmt.number(activeCount)} فلاتر نشطة`}</span>
          )}
          <button type="button" onClick={() => setFiltersOpen((v) => !v)} className={`${reportButtonSmCls} sm:hidden`} aria-expanded={filtersOpen}>
            <SlidersHorizontal /> الفلاتر
          </button>
        </>
      }
    >
      {/* Filters — collapsible below sm */}
      <div className={`${filtersOpen ? 'grid' : 'hidden'} mb-5 grid-cols-1 gap-3 rounded-2xl border border-border/60 bg-background/40 p-3 sm:grid sm:grid-cols-3 xl:grid-cols-6`}>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>من تاريخ</span>
          <input type="date" value={mFrom} onChange={(e) => setMFrom(e.target.value)} className={reportInputCls} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>إلى تاريخ</span>
          <input type="date" value={mTo} onChange={(e) => setMTo(e.target.value)} className={reportInputCls} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>العقار</span>
          <select
            value={mProperty}
            onChange={(e) => {
              setMProperty(e.target.value);
              setMUnit('');
            }}
            className={reportInputCls}
          >
            <option value="">كل العقارات</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nameAr}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>الوحدة</span>
          <select value={mUnit} onChange={(e) => setMUnit(e.target.value)} className={reportInputCls}>
            <option value="">كل الوحدات</option>
            {filterUnits.map((u) => (
              <option key={u.id} value={u.id}>
                وحدة {u.unitNumber}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>الحالة</span>
          <select value={mStatus} onChange={(e) => setMStatus(e.target.value as MaintenanceStatusFilter)} className={reportInputCls}>
            {MAINT_STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <button type="button" onClick={reset} disabled={activeCount === 0} className={`${reportButtonSmCls} h-10 w-full`}>
            <FilterX /> مسح الفلاتر
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={AlertTriangle} label="بلاغات مفتوحة" value={fmt.number(s.open)} tone={s.open > 0 ? 'danger' : 'neutral'} />
        <Tile icon={CheckCircle2} label="إصلاحات مكتملة" value={fmt.number(s.completed)} tone="success" />
        <Tile icon={Timer} label="متوسط زمن الاستجابة" value={hoursLabel(s.avgResponseHours)} tone="gold" />
        <Tile icon={Wrench} label="إجمالي التذاكر" value={fmt.number(s.total)} tone="neutral" />
      </div>

      {s.total === 0 ? (
        <div className="mt-4">
          <SectionEmpty icon={Wrench} text={activeCount > 0 ? 'لا توجد بلاغات تطابق الفلاتر' : 'لا توجد بلاغات صيانة بعد'} hint={activeCount > 0 ? 'جرّب توسيع نطاق التاريخ أو مسح الفلاتر' : undefined} />
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {/* By status */}
          <div className="rounded-2xl border border-border/60 p-4">
            <p className="text-sm font-semibold text-foreground">التذاكر حسب الحالة</p>
            <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
              {statuses
                .filter((x) => x.n > 0)
                .map((x) => (
                  <div key={x.st} style={{ width: `${(x.n / statusTotal) * 100}%`, background: TASK_STATUS_COLOR[x.st] }} title={`${TASK_STATUS_LABEL[x.st]}: ${fmt.number(x.n)}`} />
                ))}
            </div>
            <ul className="mt-3 space-y-2">
              {statuses.map((x) => (
                <li key={x.st} className="flex items-center gap-2 text-sm">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: TASK_STATUS_COLOR[x.st] }} />
                  <span className="text-muted-foreground">{TASK_STATUS_LABEL[x.st]}</span>
                  <span className="ms-auto font-semibold tabular-nums text-foreground">{fmt.number(x.n)}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* By fault */}
          <div className="rounded-2xl border border-border/60 p-4">
            <p className="text-sm font-semibold text-foreground">التذاكر حسب نوع العطل</p>
            {faults.length === 0 ? (
              <p className="mt-4 text-xs text-muted-foreground">لا توجد بيانات أعطال</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {faults.map(([fault, n]) => (
                  <li key={fault}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="text-foreground">{FAULT_LABEL[fault] ?? fault}</span>
                      <span className="font-semibold tabular-nums text-foreground">{fmt.number(n)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(n / maxFault) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Time + cost */}
          <div className="rounded-2xl border border-border/60 p-4">
            <p className="text-sm font-semibold text-foreground">الزمن والتكلفة</p>
            <dl className="mt-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-muted-foreground">متوسط زمن الاستجابة</dt>
                <dd className="font-semibold tabular-nums text-foreground">{hoursLabel(s.avgResponseHours)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-muted-foreground">متوسط زمن الإصلاح</dt>
                <dd className="font-semibold tabular-nums text-foreground">{hoursLabel(s.avgResolutionHours)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-muted-foreground">نسبة الإنجاز</dt>
                <dd className="font-semibold tabular-nums text-foreground">{fmt.number(s.completionRate, { maximumFractionDigits: 0 })}%</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                <dt className="text-sm text-muted-foreground">إجمالي تكلفة الإصلاح</dt>
                <dd className="font-semibold tabular-nums text-primary">{fmt.money(Math.round(s.totalCost))}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </ReportSection>
  );
}
