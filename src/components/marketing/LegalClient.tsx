'use client';

import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell from '@/components/marketing/MarketingShell';
import { displayCls, sectionTitleCls } from '@/components/ui/typography';

/**
 * Shared legal document page (privacy / terms), rendered inside MarketingShell.
 * `doc` selects which legal section of the CMS content to render.
 */
export default function LegalClient({
  doc,
  content,
}: {
  doc: 'privacy' | 'terms';
  content?: Record<MarketingLocale, MarketingContent>;
}) {
  return (
    <MarketingShell content={content}>
      {({ t }) => {
        const d = t.legal[doc];
        return (
          <section className="pt-32 pb-24 px-5 sm:px-6">
            <div className="max-w-3xl mx-auto">
              <header className="mb-8">
                <h1 className={displayCls}>{d.title}</h1>
                <p className="mt-2 text-sm text-[var(--mkt-olive-900)]/50">{t.legal.updated}</p>
                <p className="mt-5 text-[var(--mkt-olive-900)]/70 leading-relaxed">{d.intro}</p>
              </header>

              <div className="space-y-8">
                {d.sections.map((s, i) => (
                  <section key={i}>
                    <h2 className={`${sectionTitleCls} sm:text-xl mb-3 text-[var(--mkt-olive-900)]`}>
                      {i + 1}. {s.heading}
                    </h2>
                    <ul className="space-y-2">
                      {s.body.map((p, j) => (
                        <li key={j} className="flex gap-2.5 text-[var(--mkt-olive-900)]/70 leading-relaxed">
                          <span className="shrink-0 mt-2 w-1.5 h-1.5 rounded-full bg-[var(--mkt-brass-500)]" />
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          </section>
        );
      }}
    </MarketingShell>
  );
}
