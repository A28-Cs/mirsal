// Shared class-string constants for the Reports & Analytics workspace
// (/reports). Same convention as components/locks/lock-ui.ts: plain class
// strings on native elements, composing the canonical typography tokens,
// resolved inside the `.reports-theme` scope (globals.css — aliased to the
// locks/store warm palette so the three modules share one surface system).

import { buttonCls, labelCls } from '../ui/typography';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0';

const PRIMARY_FILL =
  'bg-primary text-primary-foreground shadow-md shadow-primary/25 hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none';

/** Primary action — solid brand-gold pill. */
export const reportButtonCls = `${BUTTON_BASE} ${buttonCls} ${PRIMARY_FILL} h-10 rounded-full px-6`;

/** Secondary action — clean card-colored pill with a hairline border. */
export const reportButtonSecondaryCls = `${BUTTON_BASE} ${buttonCls} bg-card text-foreground border border-border/70 shadow-sm hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-10 rounded-full px-5`;

/** Secondary, small — inside cards and filter bars. */
export const reportButtonSmCls = `${BUTTON_BASE} ${buttonCls} bg-card text-foreground border border-border/70 shadow-sm hover:bg-accent hover:text-accent-foreground disabled:opacity-50 h-9 rounded-full px-4 text-xs`;

/** Ghost text button (e.g. "عرض الكل"). */
export const reportGhostCls = `${BUTTON_BASE} ${buttonCls} h-8 rounded-lg px-3 text-xs text-primary hover:bg-primary/10`;

/** Text/date input + select — compact, card-colored, rounded. */
export const reportInputCls =
  'h-10 w-full rounded-xl border border-border/70 bg-card px-3 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground/70 hover:border-border focus-visible:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:opacity-60';

/** Field label above an input in a filter group. */
export const reportFieldLabelCls = `${labelCls} text-xs text-muted-foreground`;

export type ReportChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'gold';

export const chipCls =
  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap [&_svg]:size-3';

export const chipToneCls: Record<ReportChipTone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  success: 'bg-success-soft text-success-foreground',
  warning: 'bg-warning-soft text-warning-foreground',
  danger: 'bg-destructive/10 text-destructive',
  info: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  gold: 'bg-primary/10 text-primary',
};

/** Icon puck beside a card title / KPI. */
export const puckCls = 'flex size-9 shrink-0 items-center justify-center rounded-xl [&_svg]:size-4';

export const puckToneCls: Record<ReportChipTone, string> = {
  neutral: 'bg-muted text-foreground/70',
  success: 'bg-success-soft text-success-foreground',
  warning: 'bg-warning-soft text-warning-foreground',
  danger: 'bg-destructive/10 text-destructive',
  info: 'bg-sky-500/10 text-sky-600 dark:text-sky-300',
  gold: 'bg-primary/10 text-primary',
};

/** Chart palette — kept to the brand gold plus the two semantic hues so
 *  color only ever encodes meaning (revenue vs expense, good vs bad). */
export const CHART = {
  gold: '#C49A6C',
  goldSoft: 'rgba(196, 154, 108, 0.18)',
  success: '#3BA776',
  danger: '#CE4B4B',
  info: '#2563EB',
  amber: '#B9802F',
  grid: 'var(--border)',
  axis: 'var(--muted-foreground)',
} as const;
