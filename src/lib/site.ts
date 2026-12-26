// VIORA — canonical public site URL, used for SEO metadata (sitemap, robots,
// OpenGraph, canonical/metadataBase). Override per-environment with
// NEXT_PUBLIC_SITE_URL; falls back to the production marketing domain.

function normalize(url: string): string {
  return url.replace(/\/+$/, '');
}

export const SITE_URL = normalize(
  process.env.NEXT_PUBLIC_SITE_URL ?? 'https://viora.nextdigitaltest.com',
);
