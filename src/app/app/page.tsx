import type { Metadata } from 'next';
import AppClient from '@/components/marketing/AppClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'تطبيق VIORA — منصتك المحمولة لإدارة الضيافة',
  description: 'تابع الحجوزات والرسائل والتنبيهات من هاتفك مع تطبيق فيورا.',
};

export default async function AppPage() {
  const content = await getMarketingContent();
  return <AppClient content={content} />;
}
