'use client';

import Link from 'next/link';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, { PageHero } from '@/components/marketing/MarketingShell';
import { Smartphone, Bell, MessageSquare, Calendar, BarChart3, Apple, Play } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { bodyCls, cardTitleCls, metaCls, buttonCls } from '@/components/ui/typography';

type Bilingual = { ar: string; en: string };
const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

const BENEFITS: { icon: LucideIcon; title: Bilingual; desc: Bilingual }[] = [
  { icon: Smartphone, title: { ar: 'إدارة أعمالك من أي مكان', en: 'Run your business from anywhere' }, desc: { ar: 'تحكّم بجميع عملياتك اليومية عبر تطبيق واحد سريع وسهل الاستخدام.', en: 'Control all your daily operations through one fast, easy-to-use app.' } },
  { icon: Bell, title: { ar: 'متابعة فورية لكل التطورات', en: 'Instant updates on everything' }, desc: { ar: 'إشعارات لحظية لأي رسالة، حجز جديد، أو تحديث مهم.', en: 'Live notifications for any message, new booking, or important update.' } },
  { icon: MessageSquare, title: { ar: 'تواصل أسرع مع الضيوف', en: 'Faster guest communication' }, desc: { ar: 'ردود أسرع وتنظيم أفضل من خلال الصندوق الموحّد داخل التطبيق.', en: 'Faster replies and better organization via the app’s unified inbox.' } },
];

const FEATURES: { icon: LucideIcon; title: Bilingual; desc: Bilingual }[] = [
  { icon: MessageSquare, title: { ar: 'الصندوق الموحّد للرسائل', en: 'Unified message inbox' }, desc: { ar: 'إدارة جميع محادثات Airbnb وBooking.com من مكان واحد، مع واجهة واضحة لتتبّع كل ضيف واستفسار.', en: 'Manage all your Airbnb and Booking.com conversations in one place, with a clear view of every guest and inquiry.' } },
  { icon: Calendar, title: { ar: 'استعراض التقويم والتحكّم به', en: 'View and control the calendar' }, desc: { ar: 'تنقّل بين الأيام والشهور، استعرض الإشغالات، وعدّل الحجوزات بسهولة عبر تقويم مبسّط.', en: 'Move between days and months, review occupancy, and edit bookings easily on a simplified calendar.' } },
  { icon: Bell, title: { ar: 'استقبال التنبيهات بشكل لحظي', en: 'Receive live alerts' }, desc: { ar: 'تنبيهات دقيقة لأي رسالة أو حجز جديد، لتبقى على اطلاع مستمر بدون تأخير.', en: 'Precise alerts for any new message or booking, so you stay continuously informed without delay.' } },
  { icon: BarChart3, title: { ar: 'رؤية التحليلات من هاتفك', en: 'See analytics from your phone' }, desc: { ar: 'اطّلع على الإشغال، الإيرادات، والمؤشرات الأساسية لاتخاذ قرارات أسرع وأوضح.', en: 'Check occupancy, revenue and core KPIs to make faster, clearer decisions.' } },
];

/**
 * Standalone /app page — a literal port of design/Samples/"Your Control
 * Panel"'s app.tsx: PageHero, a hero-style row with App Store/Google Play
 * buttons and a phone mockup, a benefits band, a features grid, and a
 * closing CTA card.
 */
export default function AppClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ isRtl }) => (
        <>
          <PageHero
            kicker={isRtl ? 'تطبيق VIORA' : 'VIORA app'}
            title={isRtl ? <>منصتك المحمولة <span className="gold-text">لإدارة الضيافة</span></> : <>Your mobile platform <span className="gold-text">for hospitality management</span></>}
            subtitle={
              isRtl
                ? 'ابقَ على اتصال دائم بأعمالك أينما كنت. تابع الضيوف والحجوزات والرسائل والتنبيهات من هاتفك مباشرة.'
                : 'Stay connected to your business wherever you are. Track guests, bookings, messages and alerts directly from your phone.'
            }
          />

          <section className="mx-auto max-w-6xl px-6 py-16">
            <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
              <div className="order-2 lg:order-1">
                <h2 className="mkt-display text-3xl text-primary">
                  {isRtl ? <>إدارة كاملة <span className="gold-text">في جيبك</span></> : <>Full management <span className="gold-text">in your pocket</span></>}
                </h2>
                <div className="gold-divider mt-4 h-px w-24" />
                <p className={`mt-6 ${bodyCls} text-muted-foreground`}>
                  {isRtl
                    ? 'يمنحك تطبيق فيورا إمكانية إدارة وحداتك بسلاسة دون الحاجة للكمبيوتر. من الحجوزات إلى التقارير، كل شيء بين يديك.'
                    : 'The VIORA app lets you manage your units smoothly without needing a computer. From bookings to reports, everything is at your fingertips.'}
                </p>
                <div className="mt-8 flex flex-wrap gap-4">
                  <button className="inline-flex items-center gap-3 rounded-2xl bg-primary px-6 py-3 text-primary-foreground transition-transform hover:scale-[1.03]">
                    <Apple size={24} />
                    <div className="text-start">
                      <div className="text-xs opacity-70">{isRtl ? 'حمّل من' : 'Download on the'}</div>
                      <div className="text-sm font-medium">App Store</div>
                    </div>
                  </button>
                  <button className="inline-flex items-center gap-3 rounded-2xl bg-primary px-6 py-3 text-primary-foreground transition-transform hover:scale-[1.03]">
                    <Play size={24} />
                    <div className="text-start">
                      <div className="text-xs opacity-70">{isRtl ? 'حمّل من' : 'Get it on'}</div>
                      <div className="text-sm font-medium">Google Play</div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="order-1 flex justify-center lg:order-2">
                <div className="relative rounded-[3rem] border-8 border-primary bg-card p-4 shadow-2xl" style={{ width: 280, height: 560 }}>
                  <div className="absolute end-1/2 top-2 h-6 w-24 -translate-x-1/2 rounded-b-2xl bg-primary" />
                  <div className="flex h-full flex-col rounded-[2rem] bg-background p-5 pt-10">
                    <div className="mb-6 flex items-center justify-between">
                      <span className="mkt-display gold-text text-lg">VIORA</span>
                      <Bell size={16} className="text-accent" />
                    </div>
                    <div className="space-y-3">
                      <div className="rounded-2xl border border-gold/30 bg-gold/5 p-4">
                        <div className={metaCls}>{isRtl ? 'حجز جديد' : 'New booking'}</div>
                        <div className="mt-1 text-sm font-medium text-primary">{isRtl ? 'فيلا الياسمين — ٣ ليالٍ' : 'Jasmine Villa — 3 nights'}</div>
                      </div>
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <div className={metaCls}>{isRtl ? 'الإشغال هذا الشهر' : 'Occupancy this month'}</div>
                        <div className="mkt-display mt-1 text-2xl text-primary">87%</div>
                      </div>
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <div className={metaCls}>{isRtl ? 'رسائل جديدة' : 'New messages'}</div>
                        <div className="mkt-display mt-1 text-2xl text-primary">12</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="border-y border-border bg-card/40">
            <div className="mx-auto max-w-6xl px-6 py-20">
              <h2 className="mkt-display text-center text-3xl text-primary">{isRtl ? 'فوائد التطبيق' : 'App benefits'}</h2>
              <div className="gold-divider mx-auto mt-4 h-px w-24" />
              <div className="mt-14 grid gap-6 sm:grid-cols-3">
                {BENEFITS.map((b) => (
                  <div key={b.title.en} className="luxe-card rounded-2xl border border-border/60 bg-background p-8 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gold/10 text-accent">
                      <b.icon size={20} />
                    </div>
                    <h3 className={`${cardTitleCls} mt-5 text-primary`}>{pick(b.title, isRtl)}</h3>
                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{pick(b.desc, isRtl)}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="mx-auto max-w-6xl px-6 py-20">
            <h2 className="mkt-display text-center text-3xl text-primary">{isRtl ? 'ما الذي يمكنك فعله؟' : 'What can you do?'}</h2>
            <div className="gold-divider mx-auto mt-4 h-px w-24" />
            <div className="mt-14 grid gap-6 sm:grid-cols-2">
              {FEATURES.map((f) => (
                <article key={f.title.en} className="luxe-card group rounded-2xl border border-border/60 bg-card p-8">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold/10 text-accent transition-transform group-hover:scale-110">
                    <f.icon size={20} />
                  </div>
                  <h3 className={`${cardTitleCls} mt-6 text-primary`}>{pick(f.title, isRtl)}</h3>
                  <p className="mt-3 leading-relaxed text-muted-foreground">{pick(f.desc, isRtl)}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="mx-auto max-w-5xl px-6 pb-20">
            <div className="luxe-card rounded-3xl bg-primary p-12 text-center text-primary-foreground">
              <h2 className="mkt-display text-3xl">
                {isRtl ? <>جرّب <span className="gold-text">تطبيق فيورا</span> اليوم</> : <>Try the <span className="gold-text">VIORA app</span> today</>}
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-primary-foreground/80">
                {isRtl ? 'انضم لمئات المشغّلين وأدر عقاراتك من هاتفك بكل سهولة.' : 'Join hundreds of operators and manage your properties from your phone with ease.'}
              </p>
              <Link href="/register" className={`mt-8 inline-flex rounded-full bg-gold px-8 py-3 text-primary transition-transform hover:scale-[1.03] ${buttonCls}`}>
                {isRtl ? 'ابدأ الآن' : 'Get started'}
              </Link>
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
