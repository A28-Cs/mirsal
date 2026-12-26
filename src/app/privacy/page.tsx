import type { Metadata } from 'next';
import LegalClient from '@/components/marketing/LegalClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'سياسة الخصوصية | VIORA',
  description: 'سياسة خصوصية VIORA — كيف نجمع بياناتك ونستخدمها ونحميها عند استخدامك للمنصة.',
};

export default async function PrivacyPage() {
  const content = await getMarketingContent();
  return <LegalClient doc="privacy" content={content} />;
}
