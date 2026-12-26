'use client';

// PropertyPerformanceTable — every property with activity in the window,
// ranked. Revenue is the lead column (bold, with a share bar), net and the
// vs-previous-period change are the supporting columns; sortable headers
// and a 5-row pager keep a long portfolio scannable. Properties with no
// revenue, expenses or bookings in the window are omitted — a row of zeros
// says nothing.

import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, ChevronsUpDown, Trophy } from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import type { PropertyPerformance } from '@/lib/reports/analytics';
import Pagination, { usePagination } from '../ui/Pagination';
import { tableCellCls, tableHeadCls } from '../ui/typography';
import ReportSection, { SectionEmpty } from './ReportSection';
import { chipCls, chipToneCls } from './report-ui';

type SortKey = 'revenue' | 'net' | 'bookings' | 'change';

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'revenue', label: 'الإيرادات' },
  { key: 'net', label: 'الصافي' },
  { key: 'bookings', label: 'الحجوزات' },
  { key: 'change', label: 'التغير' },
];

export default function PropertyPerformanceTable({ rows, hasComparison }: { rows: PropertyPerformance[]; hasComparison: boolean }) {
  const fmt = useFormat();
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [desc, setDesc] = useState(true);

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const av = a[sortKey] ?? -Infinity;
      const bv = b[sortKey] ?? -Infinity;
      return desc ? (bv as number) - (av as number) : (av as number) - (bv as number);
    });
    return copy;
  }, [rows, sortKey, desc]);

  const pager = usePagination(sorted, 5);
  // Rank follows revenue regardless of the active sort, so #1 stays #1.
  const rankOf = useMemo(() => new Map(rows.map((r, i) => [r.id, i + 1])), [rows]);

  const toggle = (key: SortKey) => {
    if (key === sortKey) setDesc((d) => !d);
    else {
      setSortKey(key);
      setDesc(true);
    }
    pager.setPage(1);
  };

  const columns = hasComparison ? COLUMNS : COLUMNS.filter((c) => c.key !== 'change');

  return (
    <ReportSection
      icon={Trophy}
      title="أداء العقارات"
      description="ترتيب العقارات حسب الإيرادات خلال الفترة"
      bodyClassName="!px-0 !pb-0"
    >
      {rows.length === 0 ? (
        <div className="px-5 pb-5">
          <SectionEmpty icon={Trophy} text="لا توجد بيانات أداء في هذه الفترة" hint="تظهر العقارات هنا بمجرد تسجيل إيراد أو مصروف أو حجز" />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr className="border-y border-border/60 bg-muted/40">
                  <th className={`${tableHeadCls} px-5 py-2.5 text-start text-muted-foreground`}>#</th>
                  <th className={`${tableHeadCls} px-3 py-2.5 text-start text-muted-foreground`}>العقار</th>
                  <th className={`${tableHeadCls} hidden px-3 py-2.5 text-start text-muted-foreground md:table-cell`}>الوحدات</th>
                  {columns.map((c) => {
                    const active = c.key === sortKey;
                    const SortIcon = !active ? ChevronsUpDown : desc ? ChevronDown : ChevronUp;
                    return (
                      <th
                        key={c.key}
                        aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'}
                        className={`${tableHeadCls} px-3 py-2.5 text-end text-muted-foreground last:px-5`}
                      >
                        <button
                          type="button"
                          onClick={() => toggle(c.key)}
                          className={`inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:text-foreground ${active ? 'text-foreground' : ''}`}
                        >
                          {c.label}
                          <SortIcon className="size-3.5" />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pager.pageItems.map((p) => {
                  const rank = rankOf.get(p.id) ?? 0;
                  const up = (p.change ?? 0) > 0;
                  return (
                    <tr key={p.id} className="border-b border-border/50 transition-colors last:border-0 hover:bg-accent/40">
                      <td className={`${tableCellCls} px-5 py-3`}>
                        <span
                          className={`inline-flex size-7 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${
                            rank === 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/70'
                          }`}
                        >
                          {fmt.number(rank)}
                        </span>
                      </td>
                      <td className={`${tableCellCls} px-3 py-3`}>
                        <p className="truncate font-medium text-foreground">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{p.city}</p>
                      </td>
                      <td className={`${tableCellCls} hidden px-3 py-3 tabular-nums text-muted-foreground md:table-cell`}>{fmt.number(p.units)}</td>
                      <td className={`${tableCellCls} px-3 py-3 text-end`}>
                        <p className="font-semibold tabular-nums text-foreground">{fmt.money(Math.round(p.revenue))}</p>
                        <div className="ms-auto mt-1 h-1 w-24 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, p.share)}%` }} />
                        </div>
                      </td>
                      <td className={`${tableCellCls} px-3 py-3 text-end tabular-nums ${p.net < 0 ? 'text-destructive' : 'text-foreground'}`}>
                        {fmt.money(Math.round(p.net))}
                      </td>
                      <td className={`${tableCellCls} px-3 py-3 text-end tabular-nums text-muted-foreground`}>{fmt.number(p.bookings)}</td>
                      {hasComparison && (
                        <td className="px-5 py-3 text-end">
                          {p.change === null ? (
                            <span className={`${chipCls} ${chipToneCls.neutral}`}>جديد</span>
                          ) : p.change === 0 ? (
                            <span className={`${chipCls} ${chipToneCls.neutral}`}>—</span>
                          ) : (
                            <span className={`${chipCls} ${chipToneCls[up ? 'success' : 'danger']}`}>
                              {up ? <ArrowUpRight /> : <ArrowDownRight />}
                              {fmt.number(Math.abs(p.change), { maximumFractionDigits: 1 })}%
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pager.totalPages > 1 && (
            <div className="border-t border-border/60 px-5 py-3">
              <Pagination
                page={pager.page}
                totalPages={pager.totalPages}
                onChange={pager.setPage}
                total={pager.total}
                rangeStart={pager.rangeStart}
                rangeEnd={pager.rangeEnd}
              />
            </div>
          )}
        </>
      )}
    </ReportSection>
  );
}
