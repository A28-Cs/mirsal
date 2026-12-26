import type { Metadata } from 'next';
import LegalClient from '@/components/marketing/LegalClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'الشروط والأحكام | VIORA',
  description: 'الشروط والأحكام لاستخدام منصة VIORA لإدارة وتشغيل العقارات قصيرة الأجل.',
};

export default async function TermsPage() {
  const content = await getMarketingContent();
  return <LegalClient doc="terms" content={content} />;
}
