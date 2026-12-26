'use client';

import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, { PageHero } from '@/components/marketing/MarketingShell';
import { Sparkles, Target, Compass, HeartHandshake } from 'lucide-react';
import { bodyCls, cardTitleCls } from '@/components/ui/typography';

const VALUE_ICONS = [Sparkles, Target, Compass, HeartHandshake];

/**
 * Standalone /about page — a literal port of design/Samples/"Your Control
 * Panel"'s about.tsx: PageHero (title split with a gold-text highlight),
 * a two-column "قصتنا / رؤيتنا" section, then the "قيمنا" 4-card values
 * grid on a card/40 band. No mission/stats/CTA — the reference doesn't have
 * them either.
 */
export default function AboutClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ t, isRtl }) => {
        const a = t.about;
        const title = isRtl ? (
          <>نُدير عقاراتك <span className="gold-text">بروح الفخامة</span></>
        ) : (
          <>We run your properties <span className="gold-text">in the spirit of luxury</span></>
        );
        return (
          <>
            <PageHero kicker={a.eyebrow} title={title} subtitle={a.subtitle} />

            {/* Story / Vision */}
            <section className="mx-auto max-w-5xl px-6 py-20">
              <div className="grid gap-12 lg:grid-cols-2">
                <div>
                  <h2 className="mkt-display text-3xl text-primary">{a.story.title}</h2>
                  <div className="gold-divider mt-4 h-px w-24" />
                  <div className="mt-6 space-y-4">
                    {a.story.paragraphs.map((p, i) => (
                      <p key={i} className={`${bodyCls} text-muted-foreground`}>{p}</p>
                    ))}
                  </div>
                </div>
                <div>
                  <h2 className="mkt-display text-3xl text-primary">{a.vision.title}</h2>
                  <div className="gold-divider mt-4 h-px w-24" />
                  <p className={`mt-6 ${bodyCls} text-muted-foreground`}>{a.vision.desc}</p>
                </div>
              </div>
            </section>

            {/* Values */}
            <section className="border-t border-border bg-card/40">
              <div className="mx-auto max-w-6xl px-6 py-20">
                <h2 className="mkt-display text-center text-3xl text-primary">{a.values.title}</h2>
                <div className="gold-divider mx-auto mt-4 h-px w-24" />
                <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                  {a.values.items.map((v, i) => {
                    const Icon = VALUE_ICONS[i % VALUE_ICONS.length];
                    return (
                      <div key={i} className="luxe-card rounded-2xl border border-border/60 bg-background p-6 text-center">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gold/10 text-accent">
                          <Icon size={20} />
                        </div>
                        <h3 className={`${cardTitleCls} mt-5 text-primary`}>{v.title}</h3>
                        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{v.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        );
      }}
    </MarketingShell>
  );
}
