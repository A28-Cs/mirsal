'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import {
  DEFAULT_PLANS,
  pick,
  type Bilingual,
  type Plan,
  type PlanAudience,
} from '@/components/marketing/packages-content';
import MarketingShell, { PageHero } from '@/components/marketing/MarketingShell';
import { Check, Sparkles, Building2, Wrench } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { badgeCls, cardTitleCls, buttonCls } from '@/components/ui/typography';

// Owners are never a self-serve audience (their account is created by their
// operating company — 2026-08-20 permission model) and suppliers were
// removed from the product entirely, so the operator tab now speaks for
// both operators and the owners they manage, and only three audiences ever
// need a tab — no more "more roles" toggle to hide a subset behind.
const TABS: { id: PlanAudience; label: Bilingual; icon: LucideIcon }[] = [
  { id: 'operator', label: { ar: 'المشغلين والملاك', en: 'Operators & owners' }, icon: Building2 },
  { id: 'cleaning', label: { ar: 'شركات النظافة', en: 'Cleaning companies' }, icon: Sparkles },
  { id: 'maintenance', label: { ar: 'شركات الصيانة', en: 'Maintenance companies' }, icon: Wrench },
];

function PlanCard({ p, isRtl, audience }: { p: Plan; isRtl: boolean; audience: PlanAudience }) {
  const isCustom = p.price.ar === 'حسب الطلب';
  return (
    <div
      className={`luxe-card relative rounded-3xl border p-8 ${
        p.highlighted ? 'lux-invert plan-card-featured' : 'border-border/60 bg-card'
      }`}
    >
      {p.highlighted && (
        <span className={`absolute -top-3 end-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gold px-4 py-1 text-brown ${badgeCls}`}>
          {isRtl ? 'الأكثر شيوعاً' : 'Most popular'}
        </span>
      )}
      <h3 className="mkt-display text-2xl">{pick(p.name, isRtl)}</h3>
      <p className={`mt-2 text-sm ${p.highlighted ? 'opacity-70' : 'text-muted-foreground'}`}>{pick(p.tag, isRtl)}</p>
      <div className="mt-6 flex items-baseline gap-2">
        <span className="mkt-display text-4xl">{pick(p.price, isRtl)}</span>
        {!isCustom && (
          <span className={`text-sm ${p.highlighted ? 'opacity-70' : 'text-muted-foreground'}`}>{isRtl ? 'ر.س / شقة / شهر' : 'SAR / unit / month'}</span>
        )}
      </div>
      <ul className="mt-8 space-y-3">
        {p.features.map((f) => (
          <li key={f.en} className="flex items-center gap-3 text-sm">
            <Check size={16} className={p.highlighted ? 'text-gold' : 'text-accent'} />
            <span className={p.highlighted ? 'text-[#ab8049]' : undefined}>{pick(f, isRtl)}</span>
          </li>
        ))}
      </ul>
      <Link
        href={`/register?type=${audience}`}
        className={`mt-8 block rounded-full px-6 py-3 text-center transition-transform hover:scale-[1.02] ${buttonCls} ${p.highlighted ? 'bg-gold text-brown' : 'bg-primary text-primary-foreground'}`}
      >
        {isRtl ? 'ابدأ الآن' : 'Get started'}
      </Link>
    </div>
  );
}

/**
 * Standalone /packages page — a literal port of design/Samples/"Your
 * Control Panel"'s packages.tsx: PageHero, a segmented tab control (three
 * audiences: operators & owners / cleaning companies / maintenance
 * companies), and a 3-card plan grid per tab.
 */
export default function PackagesClient({
  content,
  plans = DEFAULT_PLANS,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
  plans?: Record<PlanAudience, Plan[]>;
} = {}) {
  const [active, setActive] = useState<PlanAudience>('operator');

  return (
    <MarketingShell content={content}>
      {({ isRtl }) => {
        const activePlans = plans[active];
        return (
          <>
            <PageHero
              kicker={isRtl ? 'الباقات' : 'Packages'}
              title={isRtl ? <>خطط <span className="gold-text">تنمو معك</span></> : <>Plans that <span className="gold-text">grow with you</span></>}
              subtitle={
                isRtl
                  ? 'ابدأ صغيراً وتوسّع بثقة. جميع الخطط تتضمّن الميزات الأساسية بلا رسوم إعداد.'
                  : 'Start small and scale with confidence. Every plan includes the core features, with no setup fees.'
              }
            />
            <section className="mx-auto max-w-6xl px-6 py-16">
              <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-center gap-2 rounded-full border border-border/60 bg-card p-1.5">
                {TABS.map((t) => {
                  const isActive = t.id === active;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setActive(t.id)}
                      className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm transition-all ${
                        isActive ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-primary'
                      }`}
                    >
                      <t.icon size={16} />
                      {pick(t.label, isRtl)}
                    </button>
                  );
                })}
              </div>

              <div className="mt-14 grid gap-8 lg:grid-cols-3">
                {activePlans.map((p) => (
                  <PlanCard key={p.name.en} p={p} isRtl={isRtl} audience={active} />
                ))}
              </div>

              <p className="mt-12 text-center text-sm text-muted-foreground">
                {isRtl
                  ? 'الأسعار لا تشمل ضريبة القيمة المضافة. يمكن الترقية أو التخفيض في أي وقت.'
                  : 'Prices exclude VAT. You can upgrade or downgrade at any time.'}
              </p>
            </section>
          </>
        );
      }}
    </MarketingShell>
  );
}
