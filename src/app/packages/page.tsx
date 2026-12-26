import type { Metadata } from 'next';
import PackagesClient from '@/components/marketing/PackagesClient';
import { getMarketingContent } from '@/lib/data/site-content';
import { getPlansContent } from '@/lib/data/plans';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'الباقات — VIORA',
  description: 'خطط تنمو معك: باقات لشركات النظافة، شركات الصيانة، ومشغّلي التأجير اليومي.',
};

export default async function PackagesPage() {
  const [content, plans] = await Promise.all([getMarketingContent(), getPlansContent()]);
  return <PackagesClient content={content} plans={plans} />;
}
