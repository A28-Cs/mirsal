'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { pageTitleCls, pageSubtitleCls } from './typography';

/**
 * The reference dashboard opens every screen with the same banner: a rounded
 * gradient panel (gold-soft → card → ivory) with two blurred gold orbs, a
 * pill badge, the page title, a one-line description, and the page actions
 * pushed to the opposite side.
 *
 * Ported verbatim from design/Samples "Your Control Panel (43)" so every
 * screen in the app shares one opening gesture.
 */
export default function PageHero({
  badge,
  badgeIcon: BadgeIcon,
  title,
  description,
  actions,
  icon: Icon,
}: {
  badge?: string;
  badgeIcon?: LucideIcon;
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Optional large glyph shown opposite the title (reference placeholder style). */
  icon?: LucideIcon;
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-viora-line bg-gradient-to-bl from-viora-gold-soft/60 via-card to-viora-ivory p-6 sm:p-8">
      <span className="absolute -top-24 -left-24 h-64 w-64 rounded-full bg-viora-gold/20 blur-3xl" />
      <span className="absolute -bottom-24 -right-16 h-56 w-56 rounded-full bg-viora-gold/10 blur-3xl" />

      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-3">
          {badge && (
            <span className="inline-flex items-center gap-1 rounded-full border border-viora-gold/30 bg-viora-ivory/70 px-2.5 py-1 text-xs font-medium text-viora-gold">
              {BadgeIcon && <BadgeIcon className="h-3 w-3" />}
              {badge}
            </span>
          )}
          <div className="space-y-2">
            <h1 className={`${pageTitleCls} text-foreground`}>
              {title}
            </h1>
            {description && (
              <p className={`max-w-xl leading-relaxed ${pageSubtitleCls}`}>
                {description}
              </p>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {actions}
          </div>
        )}

        {!actions && Icon && (
          <div className="relative">
            <div className="absolute inset-0 rounded-2xl bg-viora-gold/20 blur-2xl" />
            <div className="relative flex h-24 w-24 items-center justify-center rounded-2xl border border-viora-gold/30 bg-gradient-to-br from-viora-ivory to-viora-gold-soft/70 shadow-lg">
              <Icon className="h-10 w-10 text-viora-gold" strokeWidth={1.4} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
