'use client';

import type { LucideIcon } from 'lucide-react';
import { metricLabelCls, metricValueCls } from './typography';

/**
 * Tone palette for the KPI icon chip, ported from the reference dashboard.
 * Gold is the default; success/danger/warning/info are used where the number
 * itself carries a positive or negative meaning.
 */
export type StatTone = 'gold' | 'success' | 'danger' | 'warning' | 'info';

const chipTone: Record<StatTone, string> = {
  gold: 'bg-viora-gold-soft/50 text-viora-gold',
  success: 'bg-emerald-50 text-emerald-600',
  danger: 'bg-red-50 text-red-600',
  warning: 'bg-amber-50 text-amber-600',
  info: 'bg-sky-50 text-sky-600',
};

const deltaTone: Record<StatTone, string> = {
  gold: 'bg-viora-gold-soft/50 text-viora-gold',
  success: 'bg-emerald-50 text-emerald-700',
  danger: 'bg-red-50 text-red-700',
  warning: 'bg-amber-50 text-amber-700',
  info: 'bg-sky-50 text-sky-700',
};

/**
 * The reference KPI card: an elevated ivory card with a gold hairline across
 * the top, the label + icon chip on one row, then the value and an optional
 * delta pill with a hint beside it.
 */
export default function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'gold',
  delta,
  deltaIcon: DeltaIcon,
  hint,
  /** When set, the top hairline becomes a solid tone line (reference: financial report). */
  solidRule = false,
  onClick,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: StatTone;
  delta?: string;
  deltaIcon?: LucideIcon;
  hint?: string;
  solidRule?: boolean;
  onClick?: () => void;
}) {
  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      onClick={onClick}
      className={`dashboard-card relative overflow-hidden p-5 text-start transition-shadow hover:shadow-lg ${
        onClick ? 'w-full cursor-pointer' : ''
      }`}
    >
      <span
        className={`absolute inset-x-0 top-0 h-0.5 ${
          solidRule
            ? tone === 'danger'
              ? 'bg-red-500'
              : tone === 'success'
                ? 'bg-emerald-500'
                : 'bg-viora-gold'
            : 'bg-gradient-to-l from-transparent via-viora-gold to-transparent opacity-60'
        }`}
      />
      <div className="flex items-center justify-between pb-2">
        <p className={metricLabelCls}>{label}</p>
        <div className={`rounded-lg p-2 ${chipTone[tone]}`}>
          <Icon className="h-4 w-4" strokeWidth={1.6} />
        </div>
      </div>
      <div className={`${metricValueCls} text-foreground`}>
        {value}
      </div>
      {(delta || hint) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {delta && (
            <span
              className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold ${deltaTone[tone]}`}
            >
              {DeltaIcon && <DeltaIcon className="h-3 w-3" />}
              {delta}
            </span>
          )}
          {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </div>
      )}
    </Wrapper>
  );
}
