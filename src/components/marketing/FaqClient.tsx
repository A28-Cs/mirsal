'use client';

import { useState } from 'react';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, { PageHero, SectionHeading } from '@/components/marketing/MarketingShell';
import { ChevronDown } from 'lucide-react';
import { cardTitleCls, metaCls } from '@/components/ui/typography';

/**
 * Standalone /faq page — a literal port of design/Samples/"Your Control
 * Panel"'s faq.tsx: PageHero, then a single-column accordion with nothing
 * open by default and no closing CTA (the reference doesn't have one).
 */
export default function FaqClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <MarketingShell content={content}>
      {({ t }) => (
        <>
          <PageHero kicker={t.faq.eyebrow} title={t.faq.title} subtitle={t.faq.subtitle} />

          {/* Why VIORA */}
          <section className="mx-auto max-w-5xl px-6 pt-16">
            <SectionHeading eyebrow={t.why.eyebrow} title={t.why.title} subtitle={t.why.subtitle} />
            <div className="grid gap-4 sm:grid-cols-3">
              {t.why.stats.map((s, i) => (
                <div key={i} className="rounded-2xl border border-border bg-card p-6 text-center">
                  <div className="mkt-display text-2xl font-semibold text-accent">{s.value}</div>
                  <div className={`mt-1 ${metaCls}`}>{s.label}</div>
                </div>
              ))}
            </div>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              {t.why.items.map((it, i) => (
                <div key={i} className="rounded-2xl border border-border bg-card p-7">
                  <h3 className={`${cardTitleCls} text-primary`}>{it.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{it.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* FAQ accordion */}
          <section className="mx-auto max-w-3xl px-6 py-20">
            <div className="space-y-3">
              {t.faq.items.map((item, i) => {
                const open = openFaq === i;
                return (
                  <div key={i} className="luxe-shadow overflow-hidden rounded-2xl border border-border bg-card">
                    <button
                      onClick={() => setOpenFaq(open ? null : i)}
                      className="flex w-full items-center justify-between gap-4 px-6 py-5 text-start"
                      aria-expanded={open}
                    >
                      <span className={`${cardTitleCls} text-primary`}>{item.q}</span>
                      <ChevronDown size={20} className={`shrink-0 text-accent transition-transform ${open ? 'rotate-180' : ''}`} />
                    </button>
                    {open && <p className="px-6 pb-5 leading-relaxed text-muted-foreground">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
