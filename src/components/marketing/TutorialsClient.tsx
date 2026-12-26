'use client';

import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell from '@/components/marketing/MarketingShell';
import { PlayCircle, Clock, Layers, Calendar, MessageSquare, BarChart3, Lock, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { badgeCls, bodyCls, cardTitleCls, metaCls } from '@/components/ui/typography';

type Bilingual = { ar: string; en: string };
const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

const TUTORIALS: { icon: LucideIcon; title: Bilingual; duration: Bilingual; description: Bilingual }[] = [
  { icon: Layers, title: { ar: 'جولة سريعة في لوحة التحكم', en: 'A quick tour of the dashboard' }, duration: { ar: '٤ دقائق', en: '4 min' }, description: { ar: 'تعرف على أهم الأقسام والمؤشرات في لوحة تحكم VIORA.', en: 'Learn the key sections and KPIs in the VIORA dashboard.' } },
  { icon: Calendar, title: { ar: 'إدارة التقويم والحجوزات', en: 'Managing the calendar and bookings' }, duration: { ar: '٦ دقائق', en: '6 min' }, description: { ar: 'كيف تربط قنوات الحجز وتتجنب التعارضات بسهولة.', en: 'How to connect booking channels and avoid conflicts easily.' } },
  { icon: MessageSquare, title: { ar: 'التواصل الآلي مع الضيوف', en: 'Automated guest communication' }, duration: { ar: '٥ دقائق', en: '5 min' }, description: { ar: 'اضبط الرسائل التلقائية والردود الذكية لتوفير الوقت.', en: 'Set up automatic messages and smart replies to save time.' } },
  { icon: BarChart3, title: { ar: 'قراءة التقارير المالية', en: 'Reading financial reports' }, duration: { ar: '٧ دقائق', en: '7 min' }, description: { ar: 'افهم أرقامك واتخذ قرارات مبنية على بيانات دقيقة.', en: 'Understand your numbers and make decisions based on accurate data.' } },
  { icon: Lock, title: { ar: 'ربط الأقفال الذكية', en: 'Connecting smart locks' }, duration: { ar: '٥ دقائق', en: '5 min' }, description: { ar: 'دليل عملي لدمج الأقفال الذكية مع منصتك.', en: 'A practical guide to integrating smart locks with your platform.' } },
  { icon: Zap, title: { ar: 'تسعير ذكي ومنافس', en: 'Smart, competitive pricing' }, duration: { ar: '٦ دقائق', en: '6 min' }, description: { ar: 'استخدم أدوات التسعير لزيادة الإشغال والإيرادات.', en: 'Use pricing tools to boost occupancy and revenue.' } },
];

/**
 * Standalone /tutorials page — a literal port of design/Samples/"Your
 * Control Panel"'s tutorials.tsx: centered badge header, then a 3-col grid
 * of video-style cards (icon tile + duration + title + description).
 */
export default function TutorialsClient({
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
                <PlayCircle size={16} />
                {isRtl ? 'شروحات' : 'Tutorials'}
              </span>
              <h1 className="mkt-display mt-6 text-3xl font-semibold leading-[1.25] text-foreground sm:text-4xl lg:text-5xl">
                {isRtl ? 'تعلّم VIORA خطوة بخطوة' : 'Learn VIORA step by step'}
              </h1>
              <p className={`mt-4 ${bodyCls} text-muted-foreground`}>
                {isRtl
                  ? 'فيديوهات قصيرة وشروحات عملية تساعدك على استغلال كل ميزات المنصة.'
                  : 'Short videos and practical walkthroughs to help you get the most out of the platform.'}
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {TUTORIALS.map((item) => (
                <div
                  key={item.title.en}
                  className="group relative overflow-hidden rounded-2xl border border-border bg-card transition-all hover:border-accent/40 hover:shadow-lg"
                >
                  <div className="flex h-40 items-center justify-center bg-gradient-to-br from-accent/10 to-transparent">
                    <item.icon size={48} className="text-accent/70 transition-transform group-hover:scale-110" />
                  </div>
                  <div className="p-6">
                    <div className={`flex items-center gap-2 ${metaCls}`}>
                      <Clock size={14} />
                      {pick(item.duration, isRtl)}
                    </div>
                    <h3 className={`${cardTitleCls} mt-3 text-foreground`}>{pick(item.title, isRtl)}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{pick(item.description, isRtl)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </MarketingShell>
  );
}
