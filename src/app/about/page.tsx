import type { Metadata } from 'next';
import AboutClient from '@/components/marketing/AboutClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'من نحن — VIORA',
  description: 'تعرّف على فيورا: منصة إدارة العقارات الفاخرة في المملكة العربية السعودية.',
};

export default async function AboutPage() {
  const content = await getMarketingContent();
  return <AboutClient content={content} />;
}
