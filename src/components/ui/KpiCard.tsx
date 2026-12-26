'use client';

import type { LucideIcon } from 'lucide-react';
import { metricLabelCls, metricValueCls } from './typography';

/**
 * Compact KPI tile — icon chip beside a stacked label/value/hint, exactly as
 * in design/Samples "Your Control Panel vlast" (`KpiCard`). Smaller and
 * denser than `StatCard`; use this where the reference shows the tight
 * 4-up summary row (e.g. the locks page).
 */
export type KpiTone = 'gold' | 'success' | 'danger' | 'info' | 'warning';

const TONES: Record<KpiTone, { bg: string; text: string; ring: string }> = {
  gold: { bg: 'bg-viora-gold-soft/70', text: 'text-viora-gold', ring: 'ring-viora-gold/25' },
  success: { bg: 'bg-emerald-50', text: 'text-emerald-600', ring: 'ring-emerald-200' },
  danger: { bg: 'bg-rose-50', text: 'text-rose-600', ring: 'ring-rose-200' },
  info: { bg: 'bg-sky-50', text: 'text-sky-600', ring: 'ring-sky-200' },
  warning: { bg: 'bg-amber-50', text: 'text-amber-600', ring: 'ring-amber-200' },
};

export default function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'gold',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: KpiTone;
}) {
  const t = TONES[tone];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-viora-line bg-card p-4 shadow-[0_1px_0_rgba(255,255,255,0.6)_inset] transition-shadow hover:shadow-md">
      <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-l from-transparent via-viora-gold to-transparent opacity-60" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`truncate ${metricLabelCls}`}>{label}</p>
          <p className={`mt-1.5 truncate ${metricValueCls} text-foreground`}>{value}</p>
          {hint && <p className={`mt-1 truncate ${metricLabelCls}`}>{hint}</p>}
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${t.bg} ${t.text} ring-1 ${t.ring}`}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </div>
      </div>
    </div>
  );
}
