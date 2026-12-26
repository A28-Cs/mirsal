'use client';

// ReportKpiCards — the overview's headline row: net profit, revenue,
// expenses, bookings, occupancy, margin. Each card carries its label, the
// big number, a signed delta pill vs the previous equal-length window
// (only when a baseline exists — never a fabricated one) and a one-line
// hint. Tone is reserved for MEANING: green when the movement is good for
// the business, red when it's bad — so an expense increase reads red even
// though the number went "up".

import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarCheck,
  Minus,
  Percent,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import { percentChange, type FinancialTotals } from '@/lib/reports/analytics';
import { metricLabelCls } from '../ui/typography';
import { chipCls, chipToneCls, puckCls, puckToneCls, type ReportChipTone } from './report-ui';

interface KpiSpec {
  key: string;
  label: string;
  icon: LucideIcon;
  value: string;
  /** Signed % change; null → no baseline. undefined → not comparable (snapshot). */
  change: number | null | undefined;
  /** Does a positive change mean good news? */
  upIsGood: boolean;
  /** Plain caption, or a label + formatted value kept as separate nodes so
   *  the label stays translatable while the value stays locale-formatted. */
  hint?: string | { label: string; value: string };
  /** Resting puck tone when the number carries no direction. */
  tone: ReportChipTone;
}

export default function ReportKpiCards({
  totals,
  previous,
  occupancy,
  unitsCount,
  hasComparison,
}: {
  totals: FinancialTotals;
  previous: FinancialTotals | null;
  occupancy: number;
  unitsCount: number;
  hasComparison: boolean;
}) {
  const fmt = useFormat();
  const money = (n: number) => fmt.money(Math.round(n));
  const pct = (n: number) => `${fmt.number(n, { maximumFractionDigits: 1 })}%`;

  // undefined → no comparison window at all (all-time view): render no chip.
  // null → a window exists but its baseline is empty: say so explicitly.
  const cmp = (cur: number, prev: number | undefined): number | null | undefined =>
    hasComparison && previous ? percentChange(cur, prev ?? 0) : undefined;

  const cards: KpiSpec[] = [
    {
      key: 'net',
      label: 'صافي الربح',
      icon: totals.net >= 0 ? TrendingUp : TrendingDown,
      value: money(totals.net),
      change: cmp(totals.net, previous?.net),
      upIsGood: true,
      hint: totals.margin === null ? 'لا توجد إيرادات في الفترة' : `هامش ${pct(totals.margin)}`,
      tone: totals.net >= 0 ? 'success' : 'danger',
    },
    {
      key: 'revenue',
      label: 'الإيرادات',
      icon: Wallet,
      value: money(totals.revenue),
      change: cmp(totals.revenue, previous?.revenue),
      upIsGood: true,
      hint: previous && hasComparison ? { label: 'الفترة السابقة', value: money(previous.revenue) } : undefined,
      tone: 'success',
    },
    {
      key: 'expenses',
      label: 'المصروفات',
      icon: Receipt,
      value: money(totals.expenses),
      change: cmp(totals.expenses, previous?.expenses),
      upIsGood: false,
      hint: totals.commissions > 0 ? { label: 'عمولات', value: money(totals.commissions) } : undefined,
      tone: 'danger',
    },
    {
      key: 'bookings',
      label: 'عدد الحجوزات',
      icon: CalendarCheck,
      value: fmt.number(totals.bookings),
      change: cmp(totals.bookings, previous?.bookings),
      upIsGood: true,
      hint: `${fmt.number(unitsCount)} وحدة`,
      tone: 'info',
    },
    {
      key: 'occupancy',
      label: 'نسبة الإشغال',
      icon: Percent,
      value: pct(occupancy),
      change: undefined,
      upIsGood: true,
      hint: 'الحالة الحالية للوحدات',
      tone: 'gold',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {cards.map((c) => {
        const Icon = c.icon;
        let deltaTone: ReportChipTone = 'neutral';
        let DeltaIcon: LucideIcon = Minus;
        if (typeof c.change === 'number' && c.change !== 0) {
          const good = c.change > 0 ? c.upIsGood : !c.upIsGood;
          deltaTone = good ? 'success' : 'danger';
          DeltaIcon = c.change > 0 ? ArrowUpRight : ArrowDownRight;
        }
        return (
          <div key={c.key} className="surface-card relative overflow-hidden p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <p className={metricLabelCls}>{c.label}</p>
              <span className={`${puckCls} size-8 rounded-lg ${puckToneCls[c.tone]}`}>
                <Icon strokeWidth={1.8} />
              </span>
            </div>
            <p className="mt-2 text-2xl font-bold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.7rem]">
              {c.value}
            </p>
            <div className="mt-3 flex min-h-[22px] flex-wrap items-center gap-2">
              {c.change === undefined ? null : c.change === null ? (
                <span className={`${chipCls} ${chipToneCls.neutral}`}>لا توجد بيانات للمقارنة</span>
              ) : (
                <span className={`${chipCls} ${chipToneCls[deltaTone]}`}>
                  <DeltaIcon />
                  {c.change > 0 ? '+' : ''}
                  {fmt.number(c.change, { maximumFractionDigits: 1 })}%
                </span>
              )}
              {c.hint &&
                (typeof c.hint === 'string' ? (
                  <span className="truncate text-xs text-muted-foreground">{c.hint}</span>
                ) : (
                  <span className="flex min-w-0 items-baseline gap-1 text-xs text-muted-foreground">
                    <span className="truncate">{c.hint.label}</span>
                    <span className="shrink-0 font-medium tabular-nums text-foreground/80">{c.hint.value}</span>
                  </span>
                ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
