'use client';

import type { ReactNode } from 'react';
import { sectionTitleCls, pageSubtitleCls } from './typography';

/**
 * The reference's content panel: an elevated ivory card whose header carries a
 * title, a quiet one-line description, and optional trailing actions.
 */
export default function SectionCard({
  title,
  description,
  actions,
  children,
  className = '',
  bodyClassName = '',
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div className={`dashboard-card ${className}`}>
      {(title || actions) && (
        <div className="flex flex-col gap-3 border-b border-viora-line p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {title && <h2 className={`${sectionTitleCls} text-foreground`}>{title}</h2>}
            {description && (
              <p className={`mt-0.5 ${pageSubtitleCls}`}>{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={`p-5 ${bodyClassName}`}>{children}</div>
    </div>
  );
}
