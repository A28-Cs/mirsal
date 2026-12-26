'use client';

import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell from '@/components/marketing/MarketingShell';
import { ShoppingBag, Package, Check, Sparkles } from 'lucide-react';
import { badgeCls, bodyCls, cardTitleCls, buttonCls } from '@/components/ui/typography';

type Bilingual = { ar: string; en: string };
const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

type Product = { badge?: Bilingual; icon?: boolean; title: Bilingual; description: Bilingual; price: Bilingual; features: Bilingual[] };

const PRODUCTS: Product[] = [
  {
    badge: { ar: 'الأكثر طلباً', en: 'Best seller' },
    title: { ar: 'باقة الترحيب الفاخرة', en: 'Luxury welcome kit' },
    description: { ar: 'مجموعة من مستلزمات الضيافة عالية الجودة لإبهار ضيوفك منذ اللحظة الأولى.', en: 'A set of high-quality hospitality amenities to impress your guests from the first moment.' },
    price: { ar: '٢٩٩ ر.س', en: 'SAR 299' },
    features: [
      { ar: '٥٠ قطعة من لوازم الضيافة', en: '50 hospitality amenity pieces' },
      { ar: 'تغليف بشعار VIORA', en: 'VIORA-branded packaging' },
      { ar: 'توصيل سريع', en: 'Fast delivery' },
    ],
  },
  {
    badge: { ar: 'جديد', en: 'New' },
    title: { ar: 'قفل ذكي متوافق', en: 'Compatible smart lock' },
    description: { ar: 'قفل إلكتروني آمن يتكامل مباشرة مع نظام VIORA لإدارة الدخول عن بُعد.', en: 'A secure electronic lock that integrates directly with VIORA for remote access management.' },
    price: { ar: '٤٩٩ ر.س', en: 'SAR 499' },
    features: [
      { ar: 'تحكم عن بُعد', en: 'Remote control' },
      { ar: 'رموز دخول مؤقتة', en: 'Temporary access codes' },
      { ar: 'تقرير فتحات تلقائي', en: 'Automatic entry log' },
    ],
  },
  {
    badge: { ar: 'وفر ٢٠٪', en: 'Save 20%' },
    title: { ar: 'باقة النظافة الاحترافية', en: 'Professional cleaning kit' },
    description: { ar: 'مواد تنظيف ومستلزمات صيانة مختارة لتجهيز الوحدة بين كل حجز وآخر.', en: 'Selected cleaning materials and maintenance supplies to prep the unit between bookings.' },
    price: { ar: '١٩٩ ر.س', en: 'SAR 199' },
    features: [
      { ar: 'منظفات مركزة', en: 'Concentrated cleaners' },
      { ar: 'معطرات فاخرة', en: 'Luxury air fresheners' },
      { ar: 'مستلزمات تنظيف متكاملة', en: 'Complete cleaning supplies' },
    ],
  },
  {
    icon: true,
    title: { ar: 'استشارة تشغيلية', en: 'Operations consultation' },
    description: { ar: 'جلسة استشارية مع خبير VIORA لتحسين أداء وحداتك وزيادة إيراداتك.', en: 'A consulting session with a VIORA expert to improve your units’ performance and boost revenue.' },
    price: { ar: '٤٩٩ ر.س/ساعة', en: 'SAR 499/hour' },
    features: [
      { ar: 'تحليل أداء مفصل', en: 'Detailed performance analysis' },
      { ar: 'خطة عمل مخصصة', en: 'Custom action plan' },
      { ar: 'متابعة لمدة أسبوع', en: 'One week of follow-up' },
    ],
  },
];

/**
 * Standalone /store page — a literal port of design/Samples/"Your Control
 * Panel"'s store.tsx: a centered badge header (not the shared PageHero —
 * the reference uses a simpler pattern for this page), then a 4-col
 * product grid.
 */
export default function StoreClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  return (
    <MarketingShell content={content}>
      {({ isRtl }) => (
        <section className="relative overflow-hidden bg-background pb-20 pt-32">
          <div className="mx-auto max-w-6xl px-6">
            <div className="mx-auto max-w-2xl text-center">
              <span className={`inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-4 py-1.5 text-accent ${badgeCls}`}>
                <ShoppingBag size={16} />
                {isRtl ? 'المتجر' : 'Store'}
              </span>
              <h1 className="mkt-display mt-6 text-3xl font-semibold leading-[1.25] text-foreground sm:text-4xl lg:text-5xl">
                {isRtl ? 'حلول عملية لمضيفيك' : 'Practical solutions for your hosts'}
              </h1>
              <p className={`mt-4 ${bodyCls} text-muted-foreground`}>
                {isRtl
                  ? 'منتجات وخدمات مختارة تساعدك على تجهيز وحداتك وتقديم تجربة ضيف استثنائية.'
                  : 'Selected products and services to help you prep your units and deliver an exceptional guest experience.'}
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {PRODUCTS.map((item) => (
                <div
                  key={item.title.en}
                  className="relative flex flex-col rounded-2xl border border-border bg-card p-5 transition-all hover:border-accent/40 hover:shadow-lg"
                >
                  {item.badge && (
                    <span className={`absolute end-4 top-4 inline-flex items-center gap-1 rounded-full bg-accent/10 px-2.5 py-1 text-accent ${badgeCls}`}>
                      <Sparkles size={12} />
                      {pick(item.badge, isRtl)}
                    </span>
                  )}
                  {item.icon && (
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent">
                      <Package size={20} />
                    </div>
                  )}
                  <h3 className={`${cardTitleCls} mt-4 text-foreground`}>{pick(item.title, isRtl)}</h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{pick(item.description, isRtl)}</p>
                  <div className="mt-4">
                    <span className="mkt-display text-2xl font-semibold text-primary">{pick(item.price, isRtl)}</span>
                  </div>
                  <ul className="mt-4 space-y-2 border-t border-border pt-4">
                    {item.features.map((feature) => (
                      <li key={feature.en} className="flex items-start gap-2 text-sm text-muted-foreground">
                        <Check size={16} className="shrink-0 text-accent" />
                        {pick(feature, isRtl)}
                      </li>
                    ))}
                  </ul>
                  <button className={`mt-5 w-full rounded-full bg-primary py-2.5 text-primary-foreground transition-transform hover:scale-[1.02] ${buttonCls}`}>
                    {isRtl ? 'أضف إلى السلة' : 'Add to cart'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </MarketingShell>
  );
}
