import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

/**
 * Sitemap for the public marketing pages. Dashboard/auth routes are private and
 * deliberately excluded. `lastModified` is the deploy time (good enough for
 * mostly-static marketing pages).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const paths: { path: string; priority: number }[] = [
    { path: '/', priority: 1 },
    { path: '/features', priority: 0.8 },
    { path: '/integrations', priority: 0.7 },
    { path: '/about', priority: 0.7 },
    { path: '/contact', priority: 0.6 },
    { path: '/faq', priority: 0.6 },
    { path: '/privacy', priority: 0.3 },
    { path: '/terms', priority: 0.3 },
  ];

  return paths.map(({ path, priority }) => ({
    url: `${SITE_URL}${path === '/' ? '' : path}`,
    lastModified: now,
    changeFrequency: 'monthly',
    priority,
  }));
}
