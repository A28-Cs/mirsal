'use client';

// UnitStatusDonut — the portfolio's unit mix as a donut with the total in the
// middle and a legend that shows every status (zeros included, so a missing
// state is visibly zero rather than silently absent). A donut is right
// here: it's a part-to-whole question with exactly five fixed slices.

import { Building2 } from 'lucide-react';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import type { UnitStatus } from '@/types';
import { useFormat } from '@/lib/time/useFormat';
import type { UnitStatusSlice } from '@/lib/reports/analytics';
import ReportSection, { SectionEmpty } from './ReportSection';
import { CHART } from './report-ui';

export const STATUS_LABEL: Record<UnitStatus, string> = {
  available: 'متاحة',
  occupied: 'مشغولة',
  reserved: 'محجوزة',
  cleaning: 'تنظيف',
  maintenance: 'صيانة',
};

export const STATUS_COLOR: Record<UnitStatus, string> = {
  available: CHART.success,
  occupied: CHART.gold,
  reserved: CHART.amber,
  cleaning: CHART.info,
  maintenance: CHART.danger,
};

export default function UnitStatusDonut({ slices }: { slices: UnitStatusSlice[] }) {
  const fmt = useFormat();
  const total = slices.reduce((s, x) => s + x.count, 0);
  const data = slices.filter((s) => s.count > 0).map((s) => ({ name: STATUS_LABEL[s.status], value: s.count, status: s.status }));

  return (
    <ReportSection icon={Building2} title="الوحدات حسب الحالة" description="الوضع التشغيلي الحالي لكل الوحدات" className="min-h-[340px]">
      {total === 0 ? (
        <SectionEmpty icon={Building2} text="لا توجد وحدات مسجلة" />
      ) : (
        <div className="flex flex-col items-center gap-5">
          <div className="relative h-[180px] w-[180px] shrink-0">
            <PieChart width={180} height={180}>
                <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>
                  {data.map((d) => (
                    <Cell key={d.status} fill={STATUS_COLOR[d.status]} />
                  ))}
                </Pie>
                <Tooltip
                  content={(props) => {
                    const p = props.payload?.[0];
                    if (!props.active || !p) return null;
                    return (
                      <div className="rounded-xl border border-border/70 bg-popover px-3 py-1.5 text-xs shadow-lg">
                        <span className="font-semibold text-foreground">{String(p.name)}</span>
                        <span className="text-muted-foreground"> · {fmt.number(Number(p.value))}</span>
                      </div>
                    );
                  }}
                />
            </PieChart>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold leading-none tabular-nums text-foreground">{fmt.number(total)}</span>
              <span className="mt-1 text-xs text-muted-foreground">إجمالي الوحدات</span>
            </div>
          </div>
          <ul className="grid w-full min-w-0 grid-cols-2 gap-x-6 gap-y-2.5">
            {slices.map((s) => (
              <li key={s.status} className="flex items-center gap-2 text-sm">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLOR[s.status] }} />
                <span className="text-muted-foreground">{STATUS_LABEL[s.status]}</span>
                <span className="ms-auto flex items-baseline gap-1.5">
                  <span className="font-semibold tabular-nums text-foreground">{fmt.number(s.count)}</span>
                  <span className="w-9 text-end text-xs tabular-nums text-muted-foreground">{fmt.number(s.share, { maximumFractionDigits: 0 })}%</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ReportSection>
  );
}
