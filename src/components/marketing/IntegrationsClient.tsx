'use client';

import Link from 'next/link';
import Image from 'next/image';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, {
  PageHero,
  CHANNEL_LOGOS,
  INTEGRATION_ICONS,
} from '@/components/marketing/MarketingShell';
import { Globe } from 'lucide-react';
import { badgeCls, cardTitleCls, buttonCls } from '@/components/ui/typography';

/**
 * Standalone /integrations page — the integrations section that used to live
 * on the home page (now removed from home, linked only). CMS-driven via the
 * same `integrations` content section.
 *
 * Ported off the legacy `--mkt-*` custom properties onto the same semantic
 * tokens (background/foreground/card/border/muted-foreground/gold…) and the
 * `.lux-invert` dark-panel utility the home page uses. The old markup leaned
 * on `--mkt-olive-900` both as the page's primary TEXT colour (correctly
 * inverts light↔dark) and, here, as an "always-dark" panel BACKGROUND — since
 * that variable flips to cream in dark mode, the panel meant to stay a dark
 * accent turned into a glaring bright block. `.lux-invert` is a dedicated
 * always-dark surface (independent of the text-colour variable) that mirrors
 * exactly what the home page's "results" band and closing CTA already do.
 */
export default function IntegrationsClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ t, isRtl, Arrow }) => (
        <>
          <PageHero kicker={t.integrations.eyebrow} title={t.integrations.title} subtitle={t.integrations.subtitle} />

          {/* Channel logos strip — each mark sits on its own plaque (light in
              both themes) so dark-text wordmarks like Booking.com/Trip.com
              stay legible instead of reading as near-invisible on a dark row. */}
          <section className="pb-10 px-5 sm:px-6">
            <div className="max-w-7xl mx-auto">
              <div className="flex flex-wrap items-center justify-center gap-3 py-6 px-6 rounded-2xl border border-border bg-secondary/60">
                {CHANNEL_LOGOS.map((logo) => (
                  <div key={logo.name} className="logo-plaque flex h-12 items-center justify-center gap-1.5 rounded-xl px-3">
                    {logo.iconSrc && logo.wordSrc ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={logo.iconSrc} alt="" aria-hidden="true" className="h-6 w-6 object-contain" />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={logo.wordSrc} alt={logo.name} className="logo-img h-4 w-auto object-contain" />
                      </>
                    ) : (
                      <Image src={logo.src} alt={logo.name} width={100} height={24} className="logo-img h-5 w-auto object-contain" />
                    )}
                  </div>
                ))}
                <div className="logo-plaque flex h-12 items-center justify-center rounded-xl px-4">
                  <span className="text-sm font-semibold text-foreground">Channex</span>
                </div>
                <div className="logo-plaque flex h-12 items-center justify-center rounded-xl px-4">
                  <span className="text-sm font-semibold text-foreground">Tap</span>
                </div>
              </div>
            </div>
          </section>

          {/* Integration groups — an always-dark accent panel (see the class
              comment above for why this can't just be a `--mkt-olive-900` bg). */}
          <section className="pb-16 px-5 sm:px-6">
            <div className="lux-invert max-w-7xl mx-auto rounded-3xl py-14 px-6 sm:px-10">
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {t.integrations.groups.map((g, i) => {
                  const Icon = INTEGRATION_ICONS[i] ?? Globe;
                  return (
                    <div key={i} className="bg-white/[0.06] border border-white/10 rounded-2xl p-6 hover:bg-white/[0.1] transition-colors">
                      <div className="w-11 h-11 rounded-xl bg-gold/20 flex items-center justify-center mb-4"><Icon size={20} className="text-gold-soft" /></div>
                      <h3 className={`${cardTitleCls} mb-1.5`}>{g.title}</h3>
                      <p className="text-sm text-white/60 mb-4 leading-relaxed">{g.desc}</p>
                      <div className="flex flex-wrap gap-2">
                        {g.items.map((it) => (
                          <span key={it} className={`${badgeCls} px-2.5 py-1 bg-white/10 rounded-full text-white/85`}>{it}</span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-center text-xs text-white/40 mt-8">{t.integrations.note}</p>
            </div>
          </section>

          {/* CTA */}
          <section className="pb-24 px-5 sm:px-6">
            <div className="max-w-3xl mx-auto text-center">
              <Link href="/register" className={`inline-flex items-center gap-2 rounded-full bg-primary px-8 py-4 text-primary-foreground transition-transform hover:scale-[1.03] ${buttonCls}`}>
                <span>{isRtl ? 'ابدأ الآن' : 'Get started'}</span><Arrow size={16} />
              </Link>
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
