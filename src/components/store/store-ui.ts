// Shared class-string constants + helpers for the Store redesign (/store),
// modeled on the warm soft-surface system the Smart Lock Management
// dashboard introduced (reference: design-boost-glow.lovable.app) and the
// premium product-card anatomy of premium-shop-facelift.lovable.app. Same
// pattern as src/components/locks/lock-ui.ts: plain class strings applied to
// native elements (VIORA has neither shadcn nor Radix), composing the
// canonical src/components/ui/typography.ts tokens for text role.
//
// Everything here must live inside the `.store-theme` scope (globals.css)
// for its tokens to resolve — that scope (aliased onto `.locks-theme`'s
// rules) owns `--success`/`--warning`, `.surface-card`, and the two-layer
// card shadow this module uses.
//
// Button family: identical to lock-ui.ts's canon — every primary action is
// the dashboard's signature SOLID gold pill, secondary is a white hairline
// pill, same heights, so the store's CTAs match every other redesigned
// module instead of introducing a third button language.

import { PRODUCT_CATEGORIES } from '@/lib/store-products';
import { buttonCls } from '../ui/typography';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0';

const PRIMARY_FILL =
  'bg-primary text-primary-foreground shadow-md shadow-primary/25 hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none';

/** Primary action — header's "إضافة منتج". Same proportions as lockButtonCls. */
export const storeButtonCls = `${BUTTON_BASE} ${buttonCls} ${PRIMARY_FILL} h-10 rounded-full px-8`;

/** Primary, small — product card's WhatsApp order CTA (full width in card footer). */
export const storeButtonSmCls = `${BUTTON_BASE} ${buttonCls} ${PRIMARY_FILL} h-10 rounded-full px-4 text-sm`;

/** Secondary action — white pill + hairline border. */
export const storeButtonSecondaryCls = `${BUTTON_BASE} ${buttonCls} bg-card text-foreground border border-border/70 shadow-sm hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-10 rounded-full px-5`;

/** 32×32 ghost icon button (edit). */
export const storeIconButtonCls = `${BUTTON_BASE} hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-8 w-8 rounded-lg`;

/** 32×32 destructive icon button (delete). */
export const storeIconButtonDangerCls = `${BUTTON_BASE} text-destructive hover:bg-destructive/10 focus-visible:ring-destructive/40 disabled:opacity-50 h-8 w-8 rounded-lg`;

/** Chip tones — reused from the locks module's soft-tinted vocabulary.
 *  `danger` doubles as the sale/discount badge tone. */
export const chipToneCls = {
  success: 'bg-success-soft text-success-foreground',
  warning: 'bg-warning-soft text-warning-foreground',
  danger: 'bg-destructive/10 text-destructive',
  neutral: 'bg-muted text-muted-foreground',
} as const;

export type StoreChipTone = keyof typeof chipToneCls;

export const chipCls = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium';
export const chipMicroCls = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium';

// Category → icon is now `CategoryGlyph.tsx` (a switch over statically
// referenced icons, not a Record<> lookup assigned to a render-time
// variable — see that file for why).

export function categoryLabel(category: string): string {
  return PRODUCT_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}

/**
 * Curated emoji palette grouped by category — the lister picks one as the
 * product's logo/thumbnail (no photo upload flow). Moved from store/page.tsx
 * unchanged so ProductFormModal keeps using the exact same data.
 */
export const EMOJI_PALETTE: { label: string; emojis: string[] }[] = [
  { label: 'مستلزمات الضيافة', emojis: ['🧴', '☕', '💧', '🧻', '🍫', '🍬', '🧼', '🪥', '🧷', '🎁'] },
  { label: 'مواد التنظيف', emojis: ['🧽', '🧹', '🗑️', '🪣', '🧤', '🚿', '♻️', '🫧', '🧯', '🧴'] },
  { label: 'مفروشات', emojis: ['🛏️', '🧺', '🛌', '🧵', '🪡', '🧶', '🧦', '👕', '🏨', '🛋️'] },
  { label: 'المطبخ', emojis: ['🍽️', '🫖', '🍴', '🥄', '🍵', '🫕', '🍶', '🧊', '🔪', '🥣'] },
  { label: 'الصيانة', emojis: ['💡', '🔋', '🧰', '🔧', '🔨', '🪛', '⚡', '🔌', '🧲', '🛠️'] },
];
