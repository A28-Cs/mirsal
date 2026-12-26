import type { Metadata } from 'next';
import FeaturesClient from '@/components/marketing/FeaturesClient';
import { getMarketingContent } from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'المزايا — VIORA',
  description: 'استكشف مزايا VIORA: إدارة الحجوزات، مهام التشغيل، الصيانة، الأقفال الذكية، والتقارير المالية في منصة واحدة.',
};

export default async function FeaturesPage() {
  // Same CMS resolver as the home page (defaults + admin overrides), so admin
  // edits flow through here too. Falls back to defaults if the DB is down.
  const content = await getMarketingContent();
  return <FeaturesClient content={content} />;
}
