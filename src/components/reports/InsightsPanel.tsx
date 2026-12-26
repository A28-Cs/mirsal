'use client';

// InsightsPanel — the "so what" column: rule-based findings computed by
// lib/reports/analytics.ts buildInsights() over numbers already on the page
// (top performer, biggest mover, margin pressure, channel concentration,
// stale maintenance). Tone encodes the direction of the finding; an empty
// list gets an honest placeholder instead of filler.

import { AlertTriangle, ArrowDownRight, ArrowUpRight, Info, Lightbulb } from 'lucide-react';
import type { Insight, InsightTone } from '@/lib/reports/analytics';
import ReportSection, { SectionEmpty } from './ReportSection';
import { chipCls, chipToneCls, puckCls, puckToneCls, type ReportChipTone } from './report-ui';

const TONE: Record<InsightTone, { chip: ReportChipTone; icon: typeof Info }> = {
  positive: { chip: 'success', icon: ArrowUpRight },
  negative: { chip: 'danger', icon: ArrowDownRight },
  warning: { chip: 'warning', icon: AlertTriangle },
  neutral: { chip: 'neutral', icon: Info },
};

export default function InsightsPanel({ insights }: { insights: Insight[] }) {
  return (
    <ReportSection icon={Lightbulb} tone="gold" title="استنتاجات تحليلية" description="ملاحظات مستخرجة من بيانات الفترة المحددة" className="h-full">
      {insights.length === 0 ? (
        <SectionEmpty icon={Lightbulb} text="لا توجد استنتاجات كافية بعد" hint="تظهر الملاحظات تلقائياً عند توفر بيانات مقارنة" />
      ) : (
        <ul className="space-y-2.5">
          {insights.map((i) => {
            const t = TONE[i.tone];
            const Icon = t.icon;
            return (
              <li key={i.id} className="flex gap-3 rounded-2xl border border-border/60 bg-background/40 p-3 transition-colors hover:border-primary/30">
                <span className={`${puckCls} size-8 rounded-lg ${puckToneCls[t.chip]}`}>
                  <Icon strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-sm font-semibold leading-snug text-foreground">{i.title}</p>
                    {i.subject && <span className={`${chipCls} ${chipToneCls.gold} max-w-full truncate`}>{i.subject}</span>}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{i.detail}</p>
                  {i.metric && <p className="mt-1 text-xs font-semibold tabular-nums text-foreground">{i.metric}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </ReportSection>
  );
}
