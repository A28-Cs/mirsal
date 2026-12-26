// VIORA — /packages plan resolver
//
// The public pricing page reads plans from the `plans` table (managed at
// /(dashboard)/plans) grouped by audience. If an audience has no visible
// rows yet (fresh install) or the DB is unreachable, that audience falls
// back to the code defaults in `packages-content.ts` — a DB hiccup or an
// empty tab never blanks the public page. Mirrors the resilience pattern
// used by `@/lib/data/site-content.ts`.

import { prisma } from '@/lib/prisma';
import { formatNumber } from '@/lib/time/datetime';
import { DEFAULT_TIMEZONE } from '@/lib/prefs/preferences';
import {
  DEFAULT_PLANS,
  type Plan,
  type PlanAudience,
  type Bilingual,
} from '@/components/marketing/packages-content';

const AUDIENCES: PlanAudience[] = ['cleaning', 'operator', 'maintenance'];

function wrap(s: string): Bilingual {
  return { ar: s, en: s };
}

/** DB stores a single Arabic-only price/name/description; the "en" side just
 * reuses the same digits/string until the admin editor grows locale support. */
function priceBilingual(priceMinor: number, isCustomPrice: boolean): Bilingual {
  if (isCustomPrice) return { ar: 'حسب الطلب', en: 'Custom' };
  const major = Math.round(priceMinor / 100);
  return {
    ar: formatNumber(major, { language: 'ar', timezone: DEFAULT_TIMEZONE }),
    en: formatNumber(major, { language: 'en', timezone: DEFAULT_TIMEZONE }),
  };
}

export async function getPlansContent(): Promise<Record<PlanAudience, Plan[]>> {
  try {
    const rows = await prisma.plan.findMany({
      where: { visible: true, audience: { in: AUDIENCES } },
      orderBy: [{ sortOrder: 'asc' }, { priceMinor: 'asc' }],
    });

    const byAudience: Record<PlanAudience, Plan[]> = {
      cleaning: [],
      operator: [],
      maintenance: [],
    };
    for (const row of rows) {
      const audience = row.audience as PlanAudience;
      byAudience[audience].push({
        name: wrap(row.name),
        price: priceBilingual(row.priceMinor, row.isCustomPrice),
        tag: wrap(row.description ?? ''),
        features: row.features.map(wrap),
        highlighted: row.highlighted,
      });
    }

    for (const audience of AUDIENCES) {
      if (byAudience[audience].length === 0) byAudience[audience] = DEFAULT_PLANS[audience];
    }
    return byAudience;
  } catch (err) {
    // Never let a CMS/DB hiccup take down the public pricing page.
    console.error('[plans] falling back to defaults:', err);
    return DEFAULT_PLANS;
  }
}
