import type { Metadata } from 'next';
import HostsLibraryClient from '@/components/marketing/HostsLibraryClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'مكتبة المضيفين — VIORA',
  description: 'مصادر وأدلة ونصائح احترافية لإدارة عقارات التأجير اليومي بكفاءة.',
};

export default async function HostsLibraryPage() {
  const content = await getMarketingContent();
  return <HostsLibraryClient content={content} />;
}
