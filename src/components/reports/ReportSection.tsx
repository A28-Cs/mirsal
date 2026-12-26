'use client';

// ReportSection — the one card shell every analytics block on /reports uses:
// icon puck + title + one-line description on the start side, optional
// actions on the end side, then the body. Keeping a single shell is what
// makes the page read as one system instead of the three KPI/card
// vocabularies the previous page mixed.

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cardTitleCls, metaCls } from '../ui/typography';
import { puckCls, puckToneCls, type ReportChipTone } from './report-ui';

export default function ReportSection({
  icon: Icon,
  tone = 'gold',
  title,
  description,
  actions,
  children,
  className = '',
  bodyClassName = '',
}: {
  icon?: LucideIcon;
  tone?: ReportChipTone;
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`surface-card flex min-w-0 flex-col ${className}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <span className={`${puckCls} ${puckToneCls[tone]}`}>
              <Icon strokeWidth={1.8} />
            </span>
          )}
          <div className="min-w-0">
            <h2 className={`${cardTitleCls} text-foreground`}>{title}</h2>
            {description && <p className={`${metaCls} mt-0.5`}>{description}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className={`flex-1 px-5 pb-5 pt-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/** Centered placeholder for an empty card body — same look everywhere. */
export function SectionEmpty({ icon: Icon, text, hint }: { icon: LucideIcon; text: string; hint?: string }) {
  return (
    <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border/80 px-4 py-8 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <p className="text-sm font-medium text-foreground/80">{text}</p>
      {hint && <p className={metaCls}>{hint}</p>}
    </div>
  );
}
