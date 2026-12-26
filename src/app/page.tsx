import LandingClient from '@/components/LandingClient';
import { getMarketingContent } from '@/lib/data/site-content';
import { getPlansContent } from '@/lib/data/plans';

export const dynamic = 'force-dynamic';

export default async function Home() {
  // Resolve CMS-managed content (code defaults + admin overrides) on the server
  // and hand it to the client component. Falls back to defaults if the DB is
  // unreachable, so the public page never breaks.
  // `plans` is the same DB-backed source /packages reads — this keeps the
  // home page's pricing section in sync with whatever admins edit at
  // /(dashboard)/plans instead of showing the stale code defaults.
  const [content, plans] = await Promise.all([getMarketingContent(), getPlansContent()]);
  return <LandingClient content={content} plans={plans} />;
}
