'use client';

// RevenueTrendChart — revenue vs expenses over the selected window, as a
// grouped bar chart (the question it answers: "how did money move through
// the period, and where did expenses spike?"). Daily bars for a month view,
// monthly bars for quarter/year/all. Axis direction follows the document
// direction so the timeline always runs from past → present in reading
// order, and every tick/tooltip goes through useFormat so digits and the
// currency match the user's locale.

import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import { useFormat } from '@/lib/time/useFormat';
import type { TrendPoint } from '@/lib/reports/analytics';
import ReportSection, { SectionEmpty } from './ReportSection';
import { useMeasuredWidth } from './useMeasuredWidth';
import { CHART } from './report-ui';

/** Axis ticks in the locale's own compact notation (٢٫٥ ألف / 2.5K). */
function compactMoney(n: number, fmt: ReturnType<typeof useFormat>): string {
  return fmt.number(n, { notation: 'compact', maximumFractionDigits: 1 });
}

interface TooltipEntry {
  dataKey?: string | number;
  value?: number | string;
  color?: string;
}

function TrendTooltip({
  active,
  payload,
  label,
  fmt,
  dir,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  fmt: ReturnType<typeof useFormat>;
  dir: 'rtl' | 'ltr';
}) {
  if (!active || !payload?.length) return null;
  const rev = Number(payload.find((p) => p.dataKey === 'revenue')?.value ?? 0);
  const exp = Number(payload.find((p) => p.dataKey === 'expenses')?.value ?? 0);
  return (
    <div dir={dir} className="rounded-xl border border-border/70 bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="mb-1.5 font-semibold text-foreground">{label}</p>
      <div className="space-y-1">
        <p className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: CHART.success }} /> الإيرادات
          </span>
          <span className="font-semibold text-foreground">{fmt.money(Math.round(rev))}</span>
        </p>
        <p className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: CHART.danger }} /> المصروفات
          </span>
          <span className="font-semibold text-foreground">{fmt.money(Math.round(exp))}</span>
        </p>
        <p className="flex items-center justify-between gap-4 border-t border-border/60 pt-1">
          <span className="text-muted-foreground">الصافي</span>
          <span className="font-semibold text-foreground">{fmt.money(Math.round(rev - exp))}</span>
        </p>
      </div>
    </div>
  );
}

export default function RevenueTrendChart({ points }: { points: TrendPoint[] }) {
  const fmt = useFormat();
  const { dir } = usePreferences();
  const rtl = dir === 'rtl';
  const { ref, width } = useMeasuredWidth();

  const data = useMemo(
    () =>
      points.map((p) => ({
        ...p,
        label:
          p.grain === 'day'
            ? fmt.with(p.at, { day: 'numeric' })
            : fmt.with(p.at, { month: 'short', year: points.length > 12 ? '2-digit' : undefined }),
        full:
          p.grain === 'day'
            ? fmt.date(p.at)
            : fmt.with(p.at, { month: 'long', year: 'numeric' }),
      })),
    [points, fmt],
  );
  const hasData = data.some((d) => d.revenue > 0 || d.expenses > 0);
  const dense = data.length > 16;

  return (
    <ReportSection
      icon={BarChart3}
      title="الإيرادات مقابل المصروفات"
      description="حركة الأموال خلال الفترة المحددة"
      actions={
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2.5 rounded-full" style={{ background: CHART.success }} /> الإيرادات
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2.5 rounded-full" style={{ background: CHART.danger }} /> المصروفات
          </span>
        </div>
      }
      className="min-h-[340px]"
    >
      {!hasData ? (
        <SectionEmpty icon={BarChart3} text="لا توجد حركات مالية في هذه الفترة" hint="جرّب فترة أوسع من أعلى الصفحة" />
      ) : (
        <div ref={ref} className="h-[260px] w-full" dir="ltr">
          {width > 0 && (
            <BarChart width={width} height={260} data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap={dense ? '25%' : '35%'} barGap={2}>
              <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                reversed={rtl}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: CHART.axis }}
                interval={dense ? Math.ceil(data.length / 10) - 1 : 0}
                tickMargin={8}
              />
              <YAxis
                orientation={rtl ? 'right' : 'left'}
                tickLine={false}
                axisLine={false}
                width={52}
                tick={{ fontSize: 11, fill: CHART.axis }}
                tickFormatter={(v: number) => compactMoney(v, fmt)}
              />
              <Tooltip
                cursor={{ fill: CHART.goldSoft }}
                content={(props) => (
                  <TrendTooltip
                    active={props.active}
                    payload={props.payload as unknown as TooltipEntry[]}
                    label={(props.payload?.[0]?.payload as { full?: string } | undefined)?.full ?? props.label}
                    fmt={fmt}
                    dir={dir}
                  />
                )}
              />
              <Bar dataKey="revenue" fill={CHART.success} radius={[6, 6, 0, 0]} maxBarSize={28} />
              <Bar dataKey="expenses" fill={CHART.danger} radius={[6, 6, 0, 0]} maxBarSize={28} />
            </BarChart>
          )}
        </div>
      )}
    </ReportSection>
  );
}
