// Shared Typography scale — the single canonical hierarchy for the whole
// site (dashboard, marketing, auth), not just the dashboard.
//
// Typography Reference: the tasks module ("مهام التشغيل والنظافة", ported
// from design/Samples/Clean Sweep — see src/app/(dashboard)/tasks/page.tsx
// and components/tasks/TaskBoardCard.tsx) established the Cairo direction;
// this file is the full 8-tier hierarchy built on top of it. Same pattern
// as components/tasks/task-ui.ts (plain class-string constants, not a CSS
// layer) — task-ui.ts composes the tokens below for its own text roles
// instead of duplicating literals, so there is one typography convention,
// not two.
//
// Font family + weight ceiling (Cairo, no letter-spacing, no text-transform)
// come from `.viora-app` / `body` in globals.css — these strings only carry
// size/weight/line-height, never color, so applying them never touches a
// component's palette or layout.
//
// Weight tiers (do not use weights outside this set):
//   400 (font-normal)   — body copy, captions, metadata
//   500 (font-medium)   — secondary-but-important text (labels, nav items)
//   600 (font-semibold) — headings, buttons, prominent elements
//   700 (font-bold)     — primary headings (H1), display/hero, CTAs
//
// Letter-spacing rule: never add tracking to Arabic text (joined letterforms
// break under it). The only allowed exceptions are the Latin "VIORA" brand
// wordmark (`[font-family:var(--font-display)]` on /login and /register) and
// deliberate all-caps eyebrow/section labels (e.g. Sidebar's section label).

/** Marketing hero / landing display headline. Largest tier, marketing only —
 *  never used in the dashboard (PageHero/pageTitleCls is the dashboard's
 *  largest tier). */
export const displayCls = 'text-5xl font-bold leading-tight';

/** Full-height page header title — PageHero banner only (design/Samples
 *  "Your Control Panel"). Proportionally larger than the reference's own
 *  `text-xl` page title because PageHero is a tall decorative banner; kept
 *  at text-2xl (its sm:text-3xl step dropped) rather than shrinking every
 *  hero title in the app to match the compact reference header exactly. */
export const pageTitleCls = 'text-2xl font-bold leading-tight';

/** Compact page header title — matches the reference's own header exactly
 *  (tasks/page.tsx `<h1>`). Use for headers built like the reference's own
 *  (icon chip + title + subtitle row), not the PageHero banner. */
export const pageTitleSmCls = 'text-xl font-bold leading-snug';

/** One-line description under a page title. */
export const pageSubtitleCls = 'text-xs font-normal leading-normal text-muted-foreground';

/** Section heading (H2) — SectionCard, task board column headers. Bumped up
 *  from its previous text-sm to read as an actual section heading rather
 *  than a caption; still one clear step below a page title. */
export const sectionTitleCls = 'text-lg font-semibold leading-snug';

/** Card title (H3) — TaskBoardCard task title, dashboard cards. */
export const cardTitleCls = 'text-base font-semibold leading-7';

/** Modal / dialog header title. Bold (not semibold) — a modal title is
 *  effectively a page title scoped to the dialog. */
export const modalTitleCls = 'text-lg font-bold leading-snug';

/** Body copy — form/table prose, descriptions, paragraph text. */
export const bodyCls = 'text-base font-normal leading-relaxed';

/** Button / CTA label. SemiBold, not Bold — legible and prominent without
 *  reading as heavy as a heading. */
export const buttonCls = 'text-sm font-semibold';

/** Navigation item label (sidebar, tabs, breadcrumbs). Medium weight so it
 *  reads clearly without competing with headings. */
export const navCls = 'text-sm font-medium';

/** Large stat/metric number (StatCard, KPI cards). */
export const metricValueCls = 'text-2xl font-bold leading-tight';

/** Label above a stat/metric number. */
export const metricLabelCls = 'text-xs font-normal leading-normal text-muted-foreground';

/** Secondary / metadata text (dates, unit names, counts). */
export const metaCls = 'text-xs font-normal leading-normal text-muted-foreground';

/** Form field label. */
export const labelCls = 'text-sm font-medium';

/** Status / category badge text. */
export const badgeCls = 'text-xs font-semibold';

/** Very small badge text (e.g. avatar initials, count chips). */
export const badgeMicroCls = 'text-xs font-bold';

/** Empty-state placeholder text. */
export const emptyStateCls = 'text-xs font-normal leading-normal text-muted-foreground';

/** Table header cell. */
export const tableHeadCls = 'text-xs font-semibold';

/** Table body cell. */
export const tableCellCls = 'text-sm font-normal leading-normal';
