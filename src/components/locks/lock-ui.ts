// Shared class-string constants for the Smart Lock Management Dashboard
// (/locks), modeled on the warm soft-surface system in the design reference
// (design-boost-glow.lovable.app). Same pattern as
// src/components/tasks/task-ui.ts: plain class strings applied to native
// elements (VIORA has neither shadcn nor Radix), composing the canonical
// src/components/ui/typography.ts tokens for text role.
//
// Everything here must live inside the `.locks-theme` scope (globals.css)
// for its tokens to resolve — that scope owns this module's warm palette,
// the success/warning chip pairs, and the `.surface-card` / `.code-chip`
// component classes the reference expresses in CSS rather than utilities.
//
// The button family (user-directed, 2026-08-19): every primary action is the
// dashboard's signature SOLID gold pill — the exact look of the maintenance
// module's "بلاغ صيانة جديد" button (brand #C49A6C fill, white text, soft
// gold glow) — NOT the reference's gradient, which read washed-out next to
// the rest of VIORA's CTAs. Secondary actions are clean white pills with a
// hairline border, same heights, so the gold primary stays the single
// obvious action per surface.
//   primary   → solid brand-gold pill, white text, h-10
//   secondary → white (bg-card) pill + hairline border, h-10
//   icon      → 32×32 rounded-lg ghost (and a destructive variant)

import { buttonCls, labelCls } from '../ui/typography';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0';

/** Solid gold fill shared by both primary sizes — identical utilities to the
 *  tasks module's taskButtonLgCls (the "حفظ المهمة الآن" button the user
 *  pointed at as the exact target), so every gold CTA in the app matches.
 *  Disabled goes NEUTRAL (muted gray pill), never translucent gold — the
 *  50%-opacity gold read as a washed-out/broken button when most locks had
 *  remote-unlock disabled (no TTLock id yet). */
const PRIMARY_FILL =
  'bg-primary text-primary-foreground shadow-md shadow-primary/25 hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none';

/** Primary action — the solid brand-gold pill, at the sample's exact
 *  proportions (h-10 px-8, same as taskButtonLgCls). */
export const lockButtonCls = `${BUTTON_BASE} ${buttonCls} ${PRIMARY_FILL} h-10 rounded-full px-8`;

/** Primary, small — card footer's "فتح عن بُعد". Same fill, denser box. */
export const lockButtonSmCls = `${BUTTON_BASE} ${buttonCls} ${PRIMARY_FILL} h-9 rounded-full px-4 text-xs`;

/** Secondary action — clean white pill with a hairline border. */
export const lockButtonSecondaryCls = `${BUTTON_BASE} ${buttonCls} bg-card text-foreground border border-border/70 shadow-sm hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-10 rounded-full px-5`;

/** Secondary, small — card footers and dense rows. */
export const lockButtonSecondarySmCls = `${BUTTON_BASE} ${buttonCls} bg-card text-foreground border border-border/70 shadow-sm hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-9 rounded-full px-4 text-xs`;

/** 32×32 ghost icon button (close, edit, refresh-in-row). */
export const lockIconButtonCls = `${BUTTON_BASE} hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-8 w-8 rounded-lg`;

/** 32×32 destructive icon button (delete lock, revoke code). */
export const lockIconButtonDangerCls = `${BUTTON_BASE} text-destructive hover:bg-destructive/10 focus-visible:ring-destructive/40 disabled:opacity-50 h-8 w-8 rounded-lg`;

/** Interactive inner row — access codes, activity entries, any nested list
 *  item inside a `.surface-card`. Hover warms the fill and gold-tints the
 *  border, the reference's one hover language for "this row is clickable". */
export const lockRowCls =
  'group flex items-center justify-between gap-4 rounded-2xl border border-border/60 bg-secondary/40 p-4 transition-colors hover:border-primary/40 hover:bg-accent/40';

/** Chip tones. `success` = connected / active code / healthy, `warning` =
 *  needs attention (low battery, unlinked), `danger` = offline / error,
 *  `neutral` = inactive / unknown. Soft tinted fills, never saturated. */
export const chipToneCls = {
  success: 'bg-success-soft text-success-foreground',
  warning: 'bg-warning-soft text-warning-foreground',
  danger: 'bg-destructive/10 text-destructive',
  neutral: 'bg-muted text-muted-foreground',
} as const;

export type LockChipTone = keyof typeof chipToneCls;

/** Standard chip shell (pair with a chipToneCls value). */
export const chipCls = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium';

/** Micro chip — inline inside a dense row. */
export const chipMicroCls = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium';

export const lockLabelCls = `${labelCls} leading-none`;

/** Form input chrome, sized to sit beside the h-10 pill buttons. */
export const lockInputCls =
  'flex h-10 w-full rounded-xl border border-border/70 bg-secondary/40 px-3.5 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:border-primary/50 focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

/** Native <select> with the same chrome (appearance stripped so callers can
 *  overlay their own chevron at the inline-end). */
export const lockSelectCls =
  'flex h-10 w-full cursor-pointer appearance-none items-center rounded-xl border border-border/70 bg-secondary/40 px-3.5 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:border-primary/50 focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
