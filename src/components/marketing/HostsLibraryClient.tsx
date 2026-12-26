'use client';

import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell from '@/components/marketing/MarketingShell';
import { BookOpen, Star, Users, TrendingUp, ShieldCheck, Lightbulb } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { badgeCls, bodyCls, cardTitleCls } from '@/components/ui/typography';

type Bilingual = { ar: string; en: string };
const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

const RESOURCES: { icon: LucideIcon; title: Bilingual; description: Bilingual }[] = [
  { icon: BookOpen, title: { ar: 'أدلة البدء السريع', en: 'Quick-start guides' }, description: { ar: 'خطوات عملية لإطلاق وحدتك الأولى وتحقيق أول حجوزاتك.', en: 'Practical steps to launch your first unit and land your first bookings.' } },
  { icon: Star, title: { ar: 'نصائح التقييمات الخمس نجوم', en: 'Five-star review tips' }, description: { ar: 'كيف تبني سمعة قوية وتجذب تقييمات إيجابية من الضيوف.', en: 'How to build a strong reputation and attract positive guest reviews.' } },
  { icon: Users, title: { ar: 'تجارب المضيفين الناجحين', en: 'Stories from successful hosts' }, description: { ar: 'قصص ملهمة من مضيفين حققوا نمواً ملحوظاً باستخدام VIORA.', en: 'Inspiring stories from hosts who achieved remarkable growth with VIORA.' } },
  { icon: TrendingUp, title: { ar: 'استراتيجيات التسعير', en: 'Pricing strategies' }, description: { ar: 'تعلّم كيف تضبط أسعارك ديناميكياً حسب الموسم والطلب.', en: 'Learn how to adjust your prices dynamically based on season and demand.' } },
  { icon: ShieldCheck, title: { ar: 'الامتثال والأنظمة', en: 'Compliance & regulations' }, description: { ar: 'معلومات قانونية وإجرائية لضمان تشغيل آمن ومتوافق.', en: 'Legal and procedural information to ensure safe, compliant operations.' } },
  { icon: Lightbulb, title: { ar: 'ابتكارات الضيافة', en: 'Hospitality innovations' }, description: { ar: 'أفكار لتحسين تجربة الضيف ورفع قيمة الوحدة.', en: 'Ideas to improve the guest experience and raise your unit’s value.' } },
];

/**
 * Standalone /hosts-library page — a literal port of design/Samples/"Your
 * Control Panel"'s hosts-library.tsx: centered badge header, then a 3-col
 * resource-card grid.
 */
export default function HostsLibraryClient({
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
                <BookOpen size={16} />
                {isRtl ? 'مكتبة المضيفين' : 'Hosts Library'}
              </span>
              <h1 className="mkt-display mt-6 text-3xl font-semibold leading-[1.25] text-foreground sm:text-4xl lg:text-5xl">
                {isRtl ? 'كل ما يحتاجه المضيف المحترف' : 'Everything a professional host needs'}
              </h1>
              <p className={`mt-4 ${bodyCls} text-muted-foreground`}>
                {isRtl
                  ? 'مجموعة من الأدلة والمصادر والنصائح العملية لتطوير أدائك وزيادة إيرادات وحداتك.'
                  : 'A collection of guides, resources and practical tips to improve your performance and grow your units’ revenue.'}
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {RESOURCES.map((item) => (
                <div
                  key={item.title.en}
                  className="group rounded-2xl border border-border bg-card p-6 transition-all hover:border-accent/40 hover:shadow-lg"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <item.icon size={20} />
                  </div>
                  <h3 className={`${cardTitleCls} mt-5 text-foreground`}>{pick(item.title, isRtl)}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{pick(item.description, isRtl)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </MarketingShell>
  );
}
