import type { Metadata } from 'next';
import StoreClient from '@/components/marketing/StoreClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'المتجر — VIORA',
  description: 'منتجات وحلول مخصصة لمضيفي التأجير اليومي لتجهيز الوحدات وتحسين تجربة الضيوف.',
};

export default async function StorePage() {
  const content = await getMarketingContent();
  return <StoreClient content={content} />;
}
