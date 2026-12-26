'use client';

import { badgeCls } from './typography';

/**
 * Small connectivity/status chip: a colored dot + label in a rounded-full
 * border pill. Ported from design/Samples "Your Control Panel vlast".
 */
export type PillTone = 'success' | 'danger' | 'warning' | 'info' | 'gold' | 'neutral';

const toneCls: Record<PillTone, string> = {
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  danger: 'bg-rose-50 text-rose-700 border-rose-200',
  warning: 'bg-amber-50 text-amber-700 border-amber-200',
  info: 'bg-sky-50 text-sky-700 border-sky-200',
  gold: 'bg-viora-gold-soft/70 text-viora-gold border-viora-gold/30',
  neutral: 'bg-muted text-muted-foreground border-viora-line',
};

export default function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: PillTone;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${badgeCls} ${toneCls[tone]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
