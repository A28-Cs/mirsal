import type { Metadata } from 'next';
import ServicesClient from '@/components/marketing/ServicesClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'الخدمات — VIORA',
  description: 'خدمات تشغيل وتسويق ورعاية شاملة لعقاراتك الفاخرة.',
};

export default async function ServicesPage() {
  const content = await getMarketingContent();
  return <ServicesClient content={content} />;
}
