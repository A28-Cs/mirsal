import type { Metadata } from 'next';
import HowItWorksClient from '@/components/marketing/HowItWorksClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'آلية العمل — VIORA',
  description: 'من استقبال الحجز إلى التقارير المالية — سير عمل واضح ومتّسق يضمن الجودة في كل مرحلة.',
};

export default async function HowItWorksPage() {
  const content = await getMarketingContent();
  return <HowItWorksClient content={content} />;
}
