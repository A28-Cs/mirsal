// VIORA — landing-page content resolver (CMS)
//
// The built-in marketing copy lives in code (src/components/marketing/content.ts)
// and is treated as the DEFAULT. An admin can store partial OVERRIDES in the
// `site_content` table (one row, key="landing"). At render time we DEEP-MERGE
// the override over the defaults so:
//   - untouched fields keep their code default,
//   - fields added in code later keep working without a DB migration,
//   - arrays edited by the admin REPLACE the default array wholesale (arrays
//     are treated as leaf values — partial array merging would be ambiguous).
//
// This keeps the CMS zero-risk: an empty/absent row => the page renders exactly
// the same content it does today.

import { prisma } from '@/lib/prisma';
import { MARKETING, type MarketingContent, type MarketingLocale } from '@/components/marketing/content';

export const LANDING_KEY = 'landing';

export type MarketingBundle = Record<MarketingLocale, MarketingContent>;
/** A partial override of the bundle (any subset of fields, per locale). */
export type MarketingOverride = Partial<Record<MarketingLocale, DeepPartial<MarketingContent>>>;

type DeepPartial<T> = T extends (infer U)[]
  ? U[] // arrays are leaves (replace wholesale)
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Deep-merge `override` onto `base`. Plain objects merge recursively; arrays and
 * primitives from the override REPLACE the base value. `undefined`/`null` in the
 * override is ignored (keeps the base), so an admin clearing a field doesn't blank
 * the whole page — they edit, never delete required strings.
 *
 * ARRAYS are merged INDEX-WISE: override[i] is deep-merged onto base[i]. This
 * lets a sparse override touch a single item field (e.g. features.items[2].title)
 * without dropping the sibling fields or the other items. Extra override items
 * beyond the base length are appended; primitive array elements are replaced.
 */
export function deepMerge<T>(base: T, override: unknown): T {
  if (Array.isArray(base) && Array.isArray(override)) {
    return mergeArray(base, override) as unknown as T;
  }
  if (!isPlainObject(override)) return base;
  if (!isPlainObject(base)) return (override as T) ?? base;

  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined || v === null) continue;
    const baseVal = (base as Record<string, unknown>)[k];
    if (isPlainObject(v) && isPlainObject(baseVal)) {
      out[k] = deepMerge(baseVal, v);
    } else if (Array.isArray(v) && Array.isArray(baseVal)) {
      out[k] = mergeArray(baseVal, v);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

/** Index-wise array merge (see deepMerge docs). */
function mergeArray(base: unknown[], override: unknown[]): unknown[] {
  const out = [...base];
  for (let i = 0; i < override.length; i++) {
    const ov = override[i];
    if (ov === undefined || ov === null) continue; // keep base[i]
    const bv = out[i];
    if (isPlainObject(ov) && isPlainObject(bv)) {
      out[i] = deepMerge(bv, ov);
    } else {
      out[i] = ov;
    }
  }
  return out;
}

/** The pristine code defaults (never mutated). */
export function defaultMarketing(): MarketingBundle {
  return MARKETING;
}

/**
 * Resolve the landing bundle for public rendering: code defaults with the
 * stored admin override merged on top. Falls back to pure defaults if the DB
 * is unreachable or no override row exists.
 */
export async function getMarketingContent(): Promise<MarketingBundle> {
  try {
    const row = await prisma.siteContent.findUnique({ where: { key: LANDING_KEY } });
    if (!row) return MARKETING;
    return {
      ar: deepMerge(MARKETING.ar, row.ar),
      en: deepMerge(MARKETING.en, row.en),
    };
  } catch (err) {
    // Never let a CMS/DB hiccup take down the public landing page.
    console.error('[site-content] falling back to defaults:', err);
    return MARKETING;
  }
}

/** Read the raw stored override (admin editor needs the override, not the merge). */
export async function getMarketingOverride(): Promise<MarketingOverride> {
  try {
    const row = await prisma.siteContent.findUnique({ where: { key: LANDING_KEY } });
    if (!row) return {};
    return { ar: (row.ar as DeepPartial<MarketingContent>) ?? {}, en: (row.en as DeepPartial<MarketingContent>) ?? {} };
  } catch (err) {
    console.error('[site-content] override read failed:', err);
    return {};
  }
}

/** Persist a new override (upsert the singleton row). */
export async function saveMarketingOverride(
  override: MarketingOverride,
  updatedBy?: string | null,
): Promise<void> {
  const ar = (override.ar ?? {}) as object;
  const en = (override.en ?? {}) as object;
  await prisma.siteContent.upsert({
    where: { key: LANDING_KEY },
    create: { key: LANDING_KEY, ar, en, updatedBy: updatedBy ?? null },
    // Prisma Json fields accept any JSON-serialisable value.
    update: { ar, en, updatedBy: updatedBy ?? null },
  });
}
