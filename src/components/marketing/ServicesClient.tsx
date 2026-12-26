'use client';

import Link from 'next/link';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, { PageHero } from '@/components/marketing/MarketingShell';
import { Building2, Sparkles, Megaphone, LineChart, ShieldCheck, Key } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cardTitleCls, buttonCls } from '@/components/ui/typography';

type Bilingual = { ar: string; en: string };
const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

/**
 * Standalone /services page — a literal port of design/Samples/"Your
 * Control Panel"'s services.tsx: PageHero, a 3-col card grid of six
 * services, then a single CTA link.
 */
const SERVICES: { icon: LucideIcon; title: Bilingual; desc: Bilingual }[] = [
  { icon: Building2, title: { ar: 'إدارة تشغيلية شاملة', en: 'Full operational management' }, desc: { ar: 'تشغيل يومي متكامل من استقبال الحجز حتى مغادرة الضيف.', en: 'Integrated daily operations from booking intake to guest departure.' } },
  { icon: Megaphone, title: { ar: 'تسويق متعدد القنوات', en: 'Multi-channel marketing' }, desc: { ar: 'توزيع وحداتك على Airbnb وBooking والمنصات الرائدة.', en: 'Distributing your units across Airbnb, Booking and the leading platforms.' } },
  { icon: Sparkles, title: { ar: 'تنظيف فندقي', en: 'Hotel-grade cleaning' }, desc: { ar: 'معايير نظافة فاخرة بعد كل حجز مع فرق مدرّبة.', en: 'Luxury cleaning standards after every booking, with trained teams.' } },
  { icon: Key, title: { ar: 'أقفال ذكية', en: 'Smart locks' }, desc: { ar: 'دخول ذاتي للضيف بأمان تام وبدون تسليم مفاتيح.', en: 'Fully secure guest self check-in, with no key handover.' } },
  { icon: ShieldCheck, title: { ar: 'صيانة ورعاية', en: 'Maintenance & care' }, desc: { ar: 'فحص دوري وصيانة استباقية للحفاظ على قيمة العقار.', en: 'Periodic inspection and proactive maintenance to preserve property value.' } },
  { icon: LineChart, title: { ar: 'تقارير مالية دقيقة', en: 'Precise financial reports' }, desc: { ar: 'لوحة تحكم شفّافة تعرض إيرادات ونفقات كل وحدة.', en: 'A transparent dashboard showing revenue and expenses per unit.' } },
];

export default function ServicesClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ isRtl }) => (
        <>
          <PageHero
            kicker={isRtl ? 'الخدمات' : 'Services'}
            title={isRtl ? <>حلول تشغيل <span className="gold-text">متكاملة</span></> : <>Integrated <span className="gold-text">operating solutions</span></>}
            subtitle={
              isRtl
                ? 'من الإدارة اليومية إلى التسويق والصيانة، نتولى كل تفاصيل التشغيل لتستمتع بعوائد عقارك بلا عناء.'
                : 'From daily management to marketing and maintenance, we handle every operational detail so you enjoy your property’s returns effortlessly.'
            }
          />
          <section className="mx-auto max-w-6xl px-6 py-20">
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {SERVICES.map((s) => (
                <article key={s.title.en} className="luxe-card group rounded-2xl border border-border/60 bg-card p-8">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold/10 text-accent transition-transform group-hover:scale-110">
                    <s.icon size={20} />
                  </div>
                  <h3 className={`${cardTitleCls} mt-6 text-primary`}>{pick(s.title, isRtl)}</h3>
                  <p className="mt-3 leading-relaxed text-muted-foreground">{pick(s.desc, isRtl)}</p>
                </article>
              ))}
            </div>
            <div className="mt-16 text-center">
              <Link href="/register" className={`inline-flex rounded-full bg-primary px-8 py-3 text-primary-foreground transition-transform hover:scale-[1.03] ${buttonCls}`}>
                {isRtl ? 'ابدأ رحلتك مع فيورا' : 'Start your journey with VIORA'}
              </Link>
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
