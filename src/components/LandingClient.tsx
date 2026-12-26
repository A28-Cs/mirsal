'use client';

import Link from 'next/link';
import Image from 'next/image';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, {
  CHANNEL_LOGOS,
} from '@/components/marketing/MarketingShell';
import { type Plan, type PlanAudience } from '@/components/marketing/packages-content';
import {
  Users, Globe2, ListChecks, CalendarRange, Wallet, Smartphone, KeyRound,
  CreditCard, MessagesSquare, ShieldCheck, TrendingUp, Clock, Building2,
  PlayCircle, Lock,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * Landing page — rebuilt to match the client's reference design
 * (design/Samples/"Your Control Panel"). Composition, section order and the
 * visual language are ported from that sample:
 *
 *   announcement bar → hero (copy + photo with a floating smart-lock chip)
 *   → booking-channel strip → tools grid → dark "results" band → why
 *   → how it works → screens → pricing → closing CTA
 *
 * The reference's semantic tokens (primary / accent / gold / muted …) now live
 * in globals.css, so this file uses the very utilities the sample used
 * (`text-primary`, `gold-text`, `luxe-shadow`, `bg-gold/10`, …).
 *
 * Copy still flows through the bilingual `t` bundle wherever a matching string
 * exists; the sections the reference introduced (tools, results, plans) carry
 * their ar/en copy inline — the same pattern the previous hero used.
 */

type Bilingual = { ar: string; en: string };
const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

/* Ten-tile tools grid — the heart of the reference's mid-page. */
const TOOLS: { icon: LucideIcon; title: Bilingual; desc: Bilingual }[] = [
  {
    icon: Users,
    title: { ar: 'كل ضيف… في ملف واحد', en: 'Every guest, one profile' },
    desc: { ar: 'قاعدة ضيوف موحّدة مع سجل إقامات وتفضيلات وملاحظات.', en: 'A unified guest base with stay history, preferences and notes.' },
  },
  {
    icon: Globe2,
    title: { ar: 'موقع جاهز… وحجوزات مباشرة', en: 'A ready site, direct bookings' },
    desc: { ar: 'أنشئ موقعك الخاص واستقبل حجوزات مباشرة بلا عمولات.', en: 'Launch your own site and take direct bookings commission-free.' },
  },
  {
    icon: ListChecks,
    title: { ar: 'مهام أقل… ونمو أكثر', en: 'Fewer tasks, more growth' },
    desc: { ar: 'أتمتة التنظيف والصيانة بمحرّك قواعد ذكي عند كل حدث.', en: 'Cleaning and maintenance automated by a rules engine on every event.' },
  },
  {
    icon: CalendarRange,
    title: { ar: 'حجوزات بدون فوضى', en: 'Bookings without the mess' },
    desc: { ar: 'تقويم موحّد لكل قنواتك، مزامنة لحظية عبر iCal و Channex.', en: 'One calendar for every channel, synced live via iCal and Channex.' },
  },
  {
    icon: Wallet,
    title: { ar: 'أرقام دقيقة… بلا جهد', en: 'Precise numbers, no effort' },
    desc: { ar: 'إيرادات، مصروفات، عمولات، وتقارير مالية بضغطة زر.', en: 'Revenue, expenses, commissions and financial reports in one click.' },
  },
  {
    icon: Smartphone,
    title: { ar: 'إدارة كاملة… من جوالك', en: 'Full control from your phone' },
    desc: { ar: 'تطبيق للفريق بأربع لغات لتنفيذ المهام أينما كانوا.', en: 'A four-language team app so tasks get done anywhere.' },
  },
  {
    icon: KeyRound,
    title: { ar: 'دخول سلس بلا تدخّل', en: 'Seamless, hands-off check-in' },
    desc: { ar: 'أكواد أقفال ذكية تُولَّد وترسَل للنزيل تلقائياً.', en: 'Smart-lock codes generated and sent to the guest automatically.' },
  },
  {
    icon: CreditCard,
    title: { ar: 'دفع أسرع… وحجز مؤكد', en: 'Faster payment, confirmed stay' },
    desc: { ar: 'تكامل Tap للمدفوعات المحلية بالريال السعودي.', en: 'Tap integration for local payments in Saudi riyals.' },
  },
  {
    icon: MessagesSquare,
    title: { ar: 'كل محادثاتك في مكان', en: 'Every conversation in one place' },
    desc: { ar: 'صندوق موحّد لرسائل الضيوف عبر واتساب والبريد والمنصات.', en: 'A unified inbox for guest messages across WhatsApp, email and channels.' },
  },
  {
    icon: ShieldCheck,
    title: { ar: 'وضوح كامل… وتشغيل احترافي', en: 'Full clarity, professional ops' },
    desc: { ar: 'أدوار وصلاحيات دقيقة مع سجل تدقيق كامل لكل عملية.', en: 'Fine-grained roles and permissions with a complete audit trail.' },
  },
];

/* Dark "results" band. */
const RESULTS: { icon: LucideIcon; value: Bilingual; label: Bilingual; desc: Bilingual }[] = [
  {
    icon: TrendingUp,
    value: { ar: '+٢٥٪', en: '+25%' },
    label: { ar: 'زيادة في نسب الإشغال', en: 'Higher occupancy' },
    desc: { ar: 'بفضل الربط بين القنوات العالمية والمحلية.', en: 'Thanks to global and local channel connectivity.' },
  },
  {
    icon: Clock,
    value: { ar: '+٤٠', en: '+40' },
    label: { ar: 'ساعة شهرياً موفَّرة', en: 'Hours saved monthly' },
    desc: { ar: 'عبر أدوات الأتمتة والتشغيل الذكي.', en: 'Through automation and smart operations tooling.' },
  },
  {
    icon: Building2,
    value: { ar: '×٢', en: '2×' },
    label: { ar: 'نمو في عدد الوحدات المُدارة', en: 'Growth in managed units' },
    desc: { ar: 'للمضيفين الذين اعتمدوا VIORA بالكامل.', en: 'For hosts who adopted VIORA end to end.' },
  },
];

/* The reference's pill-shaped section kicker. */
function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-card px-4 py-1.5 text-sm text-accent shadow-sm">
      <span className="h-1.5 w-1.5 rounded-full bg-gold" />
      {children}
    </span>
  );
}

export default function LandingPage({
  content,
  plans,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
  /** DB-backed plans from `getPlansContent()` — same source as /packages, so
   *  admin edits at /(dashboard)/plans show up here too. Falls back to the
   *  code defaults when the server didn't pass any (e.g. old cached RSC). */
  plans?: Record<PlanAudience, Plan[]>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ t, isRtl, Arrow, isAuthed }) => (
        <>
          {/* --------------------- Announcement bar --------------------- */}
          <div className="border-b border-border bg-secondary/40 pt-[4.5rem]">
            <div className="mx-auto flex max-w-6xl items-center justify-center gap-3 px-6 py-2.5 text-xs text-muted-foreground sm:text-sm">
              <span className="rounded-full bg-gold/15 px-2.5 py-0.5 font-medium text-accent">
                {isRtl ? 'جديد' : 'New'}
              </span>
              <span>
                {isRtl
                  ? 'تعرّف على مكتبة المضيفين الآن — مقالات ودروس عملية'
                  : 'Discover the Hosts Library now — articles and practical lessons'}
              </span>
            </div>
          </div>

          {/* ------------------------- Hero ------------------------- */}
          <section className="relative overflow-hidden">
            <div className="absolute -top-32 start-1/2 -z-10 h-96 w-[52rem] translate-x-1/2 rounded-full bg-gold/10 blur-3xl" />
            <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-20 pt-16 lg:grid-cols-2 lg:pt-24">
              <div className="fade-up order-1">
                <Kicker>{t.hero.badge}</Kicker>
                <h1 className="mkt-display mt-6 text-3xl font-semibold leading-[1.2] text-primary sm:text-4xl lg:text-5xl">
                  {t.hero.title1}
                  <br />
                  <span className="gold-text">{t.hero.title2}</span>
                </h1>
                <p className="mt-5 text-xl italic text-accent/90">
                  {isRtl
                    ? 'تجربة تشغيل تليق بعقاراتك الفاخرة'
                    : 'An operating experience worthy of your finest properties'}
                </p>
                <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">
                  {t.hero.subtitle}
                </p>

                <div className="mt-9 flex flex-wrap items-center gap-4">
                  {!isAuthed && (
                    <Link
                      href="/register"
                      className="group inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 font-medium text-primary-foreground shadow-lg shadow-primary/20 transition-all hover:scale-[1.03] hover:shadow-primary/30"
                    >
                      {t.hero.ctaPrimary}
                      <Arrow size={16} className="transition-transform duration-200 ltr:group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
                    </Link>
                  )}
                  <Link
                    href="/how-it-works"
                    className="group inline-flex items-center gap-2 rounded-full border border-border bg-card px-7 py-3.5 font-medium text-primary transition-colors hover:border-accent/50"
                  >
                    <PlayCircle size={20} className="text-accent transition-transform duration-200 group-hover:scale-110" />
                    {t.hero.ctaSecondary}
                  </Link>
                </div>

                <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-border pt-6 text-xs text-muted-foreground">
                  {(isRtl
                    ? ['بدون بطاقة ائتمان', 'إعداد خلال دقائق', 'دعم بالعربية']
                    : ['No credit card', 'Set up in minutes', 'Arabic support']
                  ).map((item) => (
                    <span key={item} className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                      {item}
                    </span>
                  ))}
                </div>
              </div>

              <div className="relative order-2">
                <div className="absolute -inset-3 -z-10 rounded-[2.5rem] bg-gradient-to-tr from-gold/15 via-transparent to-gold-soft/20 blur-2xl" />
                <div className="luxe-shadow relative overflow-hidden rounded-[2rem] border border-gold/20">
                  <Image
                    src="/marketing/hero-building.jpg"
                    alt={isRtl ? 'مبنى شقق مخدومة فاخرة' : 'A luxury serviced-apartment building'}
                    width={1400}
                    height={1200}
                    priority
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-brown/25 via-transparent to-transparent" />
                </div>
                <div className="absolute -bottom-5 end-6 flex items-center gap-3 rounded-2xl border border-gold/20 bg-card/95 px-5 py-3.5 shadow-xl backdrop-blur-sm">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <Lock size={20} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-primary">{isRtl ? 'قفل ذكي' : 'Smart lock'}</div>
                    <div className="text-xs text-muted-foreground">{isRtl ? 'كود دخول مؤقت' : 'Temporary access code'}</div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* --------------------- Booking channels --------------------- */}
          <section className="relative border-y border-border bg-card/60">
            <div className="mx-auto max-w-6xl px-6 py-16">
              <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.4fr]">
                <div className="text-center lg:text-start">
                  <Kicker>{isRtl ? 'التكامل مع قنوات الحجز' : 'Booking channel integration'}</Kicker>
                  <h2 className="mkt-display mt-5 text-2xl font-semibold text-primary sm:text-3xl">
                    {isRtl ? 'منصة واحدة تكفي… ' : 'One platform is enough — '}
                    <span className="gold-text">{isRtl ? 'تربط كل قنواتك' : 'it connects every channel'}</span>
                  </h2>
                  <p className="mt-4 text-muted-foreground">
                    {isRtl
                      ? 'اربط حساباتك في أشهر منصات الحجز العالمية والمحلية، وأدر التقويم والأسعار والحجوزات من مكانٍ واحد بلا تعارضات.'
                      : 'Connect your accounts across the leading global and local booking platforms, then run calendars, rates and reservations from one place — conflict-free.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  {CHANNEL_LOGOS.map((logo) => (
                    <div
                      key={logo.name}
                      className="group flex h-24 items-center justify-center rounded-2xl border border-border bg-card p-3 transition-all hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-lg"
                    >
                      {/* Light: colored mark on a bright plaque. Dark: the plaque
                          goes transparent and .logo-img recolors the mark to a
                          soft silhouette (see globals.css) — no glare. Plain
                          <img> so both PNG and SVG marks render without the Next
                          image optimizer (which rejects SVG here).

                          Expedia is the one exception: its yellow icon must
                          stay yellow in dark mode while only the wordmark goes
                          silver, so it renders as two pre-cropped images —
                          the icon carries no filter class, the wordmark does. */}
                      <div className="logo-plaque flex h-full w-full items-center justify-center gap-2 rounded-xl px-4">
                        {logo.iconSrc && logo.wordSrc ? (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={logo.iconSrc}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              className="h-8 w-8 object-contain transition-transform group-hover:scale-105"
                            />
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={logo.wordSrc}
                              alt={logo.name}
                              loading="lazy"
                              className="logo-img h-6 w-auto object-contain transition-transform group-hover:scale-105"
                            />
                          </>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={logo.src}
                            alt={logo.name}
                            loading="lazy"
                            className="logo-img max-h-10 w-auto object-contain transition-transform group-hover:scale-105"
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------- Tools grid ------------------------- */}
          <section className="mx-auto max-w-6xl px-6 py-24">
            <div className="text-center">
              <Kicker>{isRtl ? 'كل أدواتك في مكانٍ واحد' : 'All your tools in one place'}</Kicker>
              <h2 className="mkt-display mt-5 text-2xl font-semibold text-primary sm:text-3xl lg:text-4xl">
                {isRtl ? 'إدارة أوضح… ' : 'Clearer management, '}
                <span className="gold-text">{isRtl ? 'ونموٌ أسرع' : 'faster growth'}</span>
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
                {isRtl
                  ? 'كل ما تحتاجه لإدارة عقاراتك اليومية، مُصمَّم بذوقٍ رفيع وأداءٍ لا يتوقّف.'
                  : 'Everything you need to run your properties day to day — refined design, relentless performance.'}
              </p>
            </div>
            <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {TOOLS.map((tool) => (
                <div
                  key={tool.title.en}
                  className="group relative overflow-hidden rounded-2xl border border-border bg-card p-7 transition-all hover:-translate-y-1 hover:border-accent/50 hover:shadow-xl hover:shadow-accent/10"
                >
                  <div className="absolute -top-16 -start-16 h-32 w-32 rounded-full bg-gold/5 blur-2xl" />
                  <div className="relative">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-accent-foreground">
                      <tool.icon size={24} />
                    </div>
                    <h3 className="mkt-display mt-5 text-lg font-semibold text-primary">{pick(tool.title, isRtl)}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{pick(tool.desc, isRtl)}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-12 text-center">
              <Link
                href="/features"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-7 py-3.5 font-medium text-primary transition-colors hover:border-accent/50"
              >
                {isRtl ? 'استكشف كل المزايا' : 'Explore all features'}
                <Arrow size={16} />
              </Link>
            </div>
          </section>

          {/* ------------------------- Results band ------------------------- */}
          <section className="lux-invert relative overflow-hidden py-14">
            <div className="absolute -start-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-gold/15 blur-3xl" />
            <div className="absolute -end-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-gold/10 blur-3xl" />
            <div className="relative mx-auto max-w-5xl px-6">
              <div className="text-center">
                <span className="text-xs font-medium tracking-[0.2em] text-gold-soft">
                  {isRtl ? 'النتائج' : 'Results'}
                </span>
                <h2 className="mkt-display mt-3 text-xl font-semibold sm:text-2xl lg:text-3xl">
                  {isRtl ? 'نتائج حقيقية… ' : 'Real results — '}
                  <span className="text-gold-soft">{isRtl ? 'تحدث فرقاً في يومك' : 'they change your day'}</span>
                </h2>
              </div>
              <div className="mt-10 grid gap-4 md:grid-cols-3">
                {RESULTS.map((r) => (
                  <div key={r.label.en} className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur-sm">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gold/15 text-gold-soft">
                      <r.icon size={16} />
                    </div>
                    <div className="mkt-display mt-4 text-3xl font-semibold text-gold-soft sm:text-4xl">{pick(r.value, isRtl)}</div>
                    <div className="mt-2 text-base font-medium">{pick(r.label, isRtl)}</div>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/70">{pick(r.desc, isRtl)}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ------------------------- Closing CTA ------------------------- */}
          <section className="mx-auto max-w-6xl px-6 py-24">
            <div className="lux-invert relative overflow-hidden rounded-[2.5rem] px-8 py-16 text-center">
              <div className="absolute -top-16 -start-16 h-56 w-56 rounded-full bg-gold/15 blur-3xl" />
              <div className="absolute -bottom-16 -end-16 h-56 w-56 rounded-full bg-gold/15 blur-3xl" />
              <div className="relative">
                <p className="text-lg italic text-gold-soft">{isRtl ? 'جاهز للانطلاق؟' : 'Ready to begin?'}</p>
                <h2 className="mkt-display mx-auto mt-3 max-w-2xl text-2xl font-semibold sm:text-3xl lg:text-4xl">
                  {isRtl ? (
                    <>انقل إدارة عقاراتك <br /><span className="text-gold-soft">للمستوى التالي</span></>
                  ) : (
                    <>Take your property management <br /><span className="text-gold-soft">to the next level</span></>
                  )}
                </h2>
                <p className="mx-auto mt-4 max-w-md text-white/70">{t.cta.subtitle}</p>
                <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
                  {!isAuthed && (
                    <Link
                      href="/register"
                      className="inline-flex items-center gap-2 rounded-full bg-accent px-8 py-4 font-medium text-accent-foreground shadow-lg shadow-accent/30 transition-transform hover:scale-[1.03]"
                    >
                      {isRtl ? 'ابدأ تجربتك المجانية' : 'Start your free trial'}
                      <Arrow size={16} />
                    </Link>
                  )}
                  <Link
                    href="/faq"
                    className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-8 py-4 font-medium transition-colors hover:border-gold/50"
                  >
                    {t.nav.faq}
                  </Link>
                </div>
              </div>
            </div>
          </section>
        </>
      )}
    </MarketingShell>
  );
}
