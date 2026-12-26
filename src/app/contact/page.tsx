import type { Metadata } from 'next';
import ContactClient from '@/components/marketing/ContactClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'تواصل معنا — VIORA',
  description: 'تواصل مع فريق فيورا لإدارة عقاراتك الفاخرة.',
};

export default async function ContactPage() {
  const content = await getMarketingContent();
  return <ContactClient content={content} />;
}
