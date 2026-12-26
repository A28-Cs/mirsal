import type { Metadata } from 'next';
import IntegrationsClient from '@/components/marketing/IntegrationsClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'التكاملات | VIORA',
  description: 'تكاملات حقيقية مفعّلة داخل VIORA — منصات الحجز والمدفوعات والرسائل والأقفال الذكية.',
};

export default async function IntegrationsPage() {
  const content = await getMarketingContent();
  return <IntegrationsClient content={content} />;
}
