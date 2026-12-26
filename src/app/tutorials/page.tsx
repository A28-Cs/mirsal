import type { Metadata } from 'next';
import TutorialsClient from '@/components/marketing/TutorialsClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'شروحات — VIORA',
  description: 'فيديوهات وشروحات تعليمية خطوة بخطوة لاستخدام منصة VIORA باحترافية.',
};

export default async function TutorialsPage() {
  const content = await getMarketingContent();
  return <TutorialsClient content={content} />;
}
