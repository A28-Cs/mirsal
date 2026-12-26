'use client';

import Link from 'next/link';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, {
  PageHero,
  FEATURE_ICONS,
  CheckCircle2,
} from '@/components/marketing/MarketingShell';
import { cardTitleCls, buttonCls } from '@/components/ui/typography';

/**
 * Standalone /features page — ported from design/Samples/"Your Control
 * Panel"'s features.tsx: PageHero, a 3-col card grid with an accent icon
 * chip and hover border/shadow, then a closing CTA link. CMS-driven: reads
 * the same `features` content section, so admin edits in /landing-cms flow
 * here too.
 */
export default function FeaturesClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ t, isRtl, Arrow }) => (
        <>
          <PageHero kicker={t.features.eyebrow} title={t.features.title} subtitle={t.features.subtitle} />

          {/* Full features grid */}
          <section className="mx-auto max-w-6xl px-6 py-20">
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {t.features.items.map((f, i) => {
                const Icon = FEATURE_ICONS[i] ?? CheckCircle2;
                return (
                  <div
                    key={i}
                    className="group rounded-2xl border border-border bg-card p-7 transition-all hover:border-accent/50 hover:shadow-xl hover:shadow-accent/10"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-accent-foreground">
                      <Icon size={24} />
                    </div>
                    <h3 className={`${cardTitleCls} mt-5 text-primary`}>{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.desc}</p>
                  </div>
                );
              })}
            </div>
            <div className="mt-14 flex flex-wrap items-center justify-center gap-4 text-center">
              <Link
                href="/register"
                className={`inline-flex items-center gap-2 rounded-full bg-primary px-8 py-4 text-primary-foreground transition-transform hover:scale-[1.03] ${buttonCls}`}
              >
                {t.cta.button}
                <Arrow size={16} />
              </Link>
              <Link
                href="/integrations"
                className={`inline-flex items-center gap-2 rounded-full border border-border bg-card px-8 py-4 text-primary transition-colors hover:border-accent/50 ${buttonCls}`}
              >
                {isRtl ? 'التكاملات' : 'Integrations'}
              </Link>
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
