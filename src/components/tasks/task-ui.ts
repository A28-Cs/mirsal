// Shared class-string constants for the tasks module's "Clean Sweep" reference
// styling (design/Samples/Clean Sweep (1)). The reference uses shadcn/ui
// (Radix-backed) primitives; VIORA has neither, so rather than pull in Radix
// for one module, these are the shadcn defaults' exact utility strings
// (pulled from the reference's own src/components/ui/*.tsx) applied directly
// to plain <input>/<textarea>/<label>/<select>/<button> elements. Anything
// styled with these must live inside the `.tasks-theme` scope (globals.css)
// for the color tokens (bg-input, bg-ring, bg-primary, …) to resolve to the
// reference's actual palette instead of VIORA's neutral fallbacks.
//
// Text-role sizing/weight (not chrome) comes from ../ui/typography.ts, the
// site's one canonical typography source — this file composes those tokens
// for its label/button strings rather than duplicating literals, so the
// tasks module never drifts into its own second typography system.

import { labelCls, buttonCls } from '../ui/typography';

/** shadcn Input, from ui/input.tsx. */
export const taskInputCls =
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-muted md:text-sm';

/** shadcn Textarea, from ui/textarea.tsx. */
export const taskTextareaCls =
  'flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm';

/** shadcn Label, from ui/label.tsx — composes the canonical labelCls. */
export const taskLabelCls = `${labelCls} leading-none`;

/** shadcn Select trigger, from ui/select.tsx — applied to a native <select>
 *  (VIORA has no Radix) since the visual chrome is what needs to match. */
export const taskSelectCls =
  'flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-muted appearance-none';

/** Primary gold pill — matches the dashboard's `.lux-btn` family (see
 *  globals.css: gold fill, white text, soft gold glow) but stays token-based
 *  so the tasks module's own --primary resolves it in light AND dark. The
 *  original shadcn `rounded-md` shape was replaced with the fully-rounded
 *  pill by user request, unifying this module's buttons with the rest of the
 *  dashboard's CTAs. Composes the canonical buttonCls for text role. */
export const taskButtonCls =
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full ${buttonCls} cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground shadow-md shadow-primary/25 hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25 h-9 px-5 py-2`;

/** Primary gold pill, large — the create-form's "حفظ المهمة الآن". */
export const taskButtonLgCls =
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full ${buttonCls} cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground shadow-md shadow-primary/25 hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25 h-10 px-8`;

/** Gold-outline pill, small — card/drawer action rows. Mirrors
 *  `.lux-btn-outline` (gold text on a gold hairline, warm tint on hover);
 *  keeps its trailing text-xs size override (deliberate small-variant
 *  shrink), buttonCls still supplies the weight. */
export const taskButtonOutlineSmCls =
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full ${buttonCls} cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 border border-primary/35 bg-background text-primary shadow-sm hover:bg-primary/10 h-8 px-3.5 text-xs`;

/** Gold-outline pill, default size — header secondary actions, "عرض المزيد". */
export const taskButtonOutlineCls =
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full ${buttonCls} cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 border border-primary/35 bg-background text-primary shadow-sm hover:bg-primary/10 h-9 px-5 py-2`;
