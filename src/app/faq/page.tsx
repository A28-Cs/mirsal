import type { Metadata } from 'next';
import FaqClient from '@/components/marketing/FaqClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'الأسئلة الشائعة — VIORA',
  description: 'إجابات على أكثر الأسئلة شيوعاً حول منصة VIORA لإدارة عقارات التأجير اليومي.',
};

export default async function FaqPage() {
  const content = await getMarketingContent();
  return <FaqClient content={content} />;
}
