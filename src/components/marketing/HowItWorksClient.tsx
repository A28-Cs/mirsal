'use client';

import Link from 'next/link';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, { PageHero } from '@/components/marketing/MarketingShell';
import { buttonCls } from '@/components/ui/typography';

/**
 * Standalone /how-it-works page — ported from design/Samples/"Your Control
 * Panel"'s how-it-works.tsx: PageHero, then a vertical list of numbered
 * steps (large gold-text digit, title, description) joined by a thin gold
 * connector line, closing with the same CTA pattern as the other inner
 * pages. Previously this content lived inline on the home page under a
 * `#how` anchor; it's promoted to its own route here so the nav links to a
 * real page instead of an in-page anchor, matching the reference exactly.
 */
export default function HowItWorksClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ t, Arrow }) => (
        <>
          <PageHero kicker={t.how.eyebrow} title={t.how.title} subtitle={t.how.subtitle} />

          <section className="mx-auto max-w-5xl px-6 py-20">
            <div className="relative space-y-6">
              {t.how.steps.map((step, i) => (
                <div key={step.title} className="luxe-shadow relative rounded-3xl border border-border bg-card p-8 sm:p-10">
                  <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
                    <div className="shrink-0">
                      <span className="mkt-display gold-text text-5xl font-semibold">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                    </div>
                    <div>
                      <h3 className="text-xl font-semibold text-primary sm:text-2xl">{step.title}</h3>
                      <p className="mt-3 leading-relaxed text-muted-foreground">{step.desc}</p>
                    </div>
                  </div>
                  {i < t.how.steps.length - 1 ? (
                    <div className="absolute -bottom-3 inset-x-1/2 h-6 w-px -translate-x-1/2 bg-gold/40" />
                  ) : null}
                </div>
              ))}
            </div>
            <div className="mt-14 text-center">
              <Link
                href="/request-contact"
                className={`inline-flex items-center gap-2 rounded-full bg-primary px-8 py-4 text-primary-foreground transition-transform hover:scale-[1.03] ${buttonCls}`}
              >
                {t.cta.button}
                <Arrow size={16} />
              </Link>
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
