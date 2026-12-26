'use client';

// TaskSummaryCards — 5 compact, clickable KPI cards for the Operational Task
// Workspace: total / open / in-progress / completed / overdue. Replaces the
// previous 3-card board-column summary (still filters the SAME way — click
// to narrow, click again to clear) and adds the two new facts the redesign
// asked for: a true total and an overdue count (derived client-side, see
// isOverdue in lib/tasks/derive.ts).

import { ListChecks, CircleDot, Timer, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { KpiKey } from '@/lib/tasks/derive';
import { useFormat } from '@/lib/time/useFormat';
import { metricLabelCls, metricValueCls } from '../ui/typography';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

const CARDS: { key: KpiKey; icon: LucideIcon; labelKey: TranslationKey }[] = [
  { key: 'total', icon: ListChecks, labelKey: 'tasks.kpi.total' },
  { key: 'open', icon: CircleDot, labelKey: 'tasks.kpi.open' },
  { key: 'in_progress', icon: Timer, labelKey: 'tasks.kpi.inProgress' },
  { key: 'done', icon: CheckCircle2, labelKey: 'tasks.kpi.done' },
  { key: 'overdue', icon: AlertTriangle, labelKey: 'tasks.kpi.overdue' },
];

export default function TaskSummaryCards({
  counts,
  active,
  onSelect,
  t,
}: {
  counts: Record<KpiKey, number>;
  active: KpiKey | null;
  onSelect: (key: KpiKey | null) => void;
  t: (key: TranslationKey) => string;
}) {
  const fmt = useFormat();

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {CARDS.map(({ key, icon: Icon, labelKey }) => {
        const isActive = active === key;
        const isOverdueCard = key === 'overdue';
        const hasOverdue = isOverdueCard && counts.overdue > 0;
        return (
          <button
            key={key}
            onClick={() => onSelect(isActive ? null : key)}
            className={`rounded-2xl border bg-card p-4 text-start shadow-soft transition-all ${
              isActive ? 'ring-2 ring-primary/40 ring-offset-1' : 'hover:shadow-lifted'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className={metricLabelCls}>{t(labelKey)}</p>
              <Icon size={15} className={hasOverdue ? 'text-destructive' : 'text-muted-foreground'} />
            </div>
            <p className={`mt-1 ${metricValueCls} ${hasOverdue ? 'text-destructive' : ''}`}>{fmt.number(counts[key])}</p>
          </button>
        );
      })}
    </div>
  );
}
