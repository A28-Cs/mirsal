// VIORA — Admin-team role matrix (RBAC redesign, 2026-08-24).
//
// Replaces the old 4-department overlay (lib/departments.ts) with the 8-role
// team matrix from the approved «مصفوفة صلاحيات الفريق الإداري» document:
// every admin-team role gets an explicit view/create/edit/delete decision for
// each of the 22 admin modules — 8 × 22 = 176 decisions, no blanks.
//
// Design constraints (unchanged from the departments era)
// ──────────────────────────────────────────────────────
// • This file is the ONLY place that defines what each admin role can reach.
//   canAccessRoute() and isAllowed() delegate here; they don't keep own lists.
// • Fail-closed: a route/API key that maps to no module (and is not in the
//   SHARED_* sets) is DENIED for every team role.
// • Root admin / CEO (adminRole = null) is never restricted — it
//   short-circuits before this module is consulted.
// • tests/unit/admin-roles.test.ts pins the matrix shape (every role × every
//   module decided explicitly) and the module→route/API coverage.
//
// HTTP method → action mapping (see adminRoleCanApi):
//   GET/HEAD → view · POST → create · PUT/PATCH → edit · DELETE → delete
// Side-effect POST endpoints (`action: true` in api-permissions.ts) therefore
// require `create` on their module — deliberate: a role trusted to add rows in
// a module is trusted to trigger its actions, and one that is view-only isn't.
//
// PHASE 2 (2026-08-24): the matrix moved from a hardcoded constant to the
// `RolePermission` table so the CEO can edit it live from /admin-roles without
// a deploy. This file stays CLIENT-SAFE on purpose (no Prisma import — it is
// bundled into Sidebar/RouteGuard/Header, which are 'use client') by holding
// the live matrix as a plain in-memory value:
//   • DEFAULT_ADMIN_ROLE_MATRIX — the original static matrix. Still the seed
//     data for the migration AND the fallback baked into every JS bundle
//     (server cold-start and every browser tab start from this).
//   • getRoleMatrix()/setRoleMatrix() — a mutable module-level cache. Only
//     server-only code (src/lib/auth/role-matrix-store.ts) ever calls
//     setRoleMatrix(), after reading RolePermission from the DB — the browser
//     copy of this module never receives that call (different JS runtime
//     entirely), which is WHY the server also computes and sends each
//     admin-team session a `moduleAccess` snapshot (computeModuleAccess()) so
//     client-side gating can consult live data instead of the stale bundled
//     default — see adminRoleCanRouteFromAccess/adminRoleCanApiFromAccess.

import type { AdminRole } from '@/types';

export type AdminAction = 'view' | 'create' | 'edit' | 'delete';

export const ADMIN_ACTIONS: AdminAction[] = ['view', 'create', 'edit', 'delete'];

export const ADMIN_ROLES: AdminRole[] = [
  'product', 'tech', 'design', 'marketing',
  'sales', 'operations', 'support', 'finance',
];

/** The 22 admin modules (sidebar order). Keys are stable identifiers — adding
 *  a module means adding a key here + an explicit decision for all 8 roles. */
export const MODULE_KEYS = [
  'dashboard', 'clients', 'bookings', 'properties',
  'channels', 'tasks', 'calendar', 'locks', 'automations',
  'financial', 'party-accounts', 'reports', 'partner-owners', 'store', 'plans',
  'partnerships', 'users', 'landing-cms', 'onboarding', 'contact-requests',
  'support', 'settings',
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

/** Display labels — same 22 names as the approved permission document, used
 *  by the /admin-roles editor and anywhere else a module needs a human name
 *  outside the sidebar's per-route labels. */
export const MODULE_LABELS: Record<ModuleKey, { ar: string; en: string }> = {
  dashboard: { ar: 'لوحة التحكم', en: 'Dashboard' },
  clients: { ar: 'شركات التشغيل', en: 'Operating Companies' },
  bookings: { ar: 'الحجوزات', en: 'Bookings' },
  properties: { ar: 'العقارات', en: 'Properties' },
  channels: { ar: 'تزامن القنوات', en: 'Channel Sync' },
  tasks: { ar: 'مهام التشغيل', en: 'Operations Tasks' },
  calendar: { ar: 'التقويم التشغيلي', en: 'Operations Calendar' },
  locks: { ar: 'الأقفال الذكية', en: 'Smart Locks' },
  automations: { ar: 'الأتمتة', en: 'Automation' },
  financial: { ar: 'التقارير المالية', en: 'Financial Reports' },
  'party-accounts': { ar: 'الحسابات الجارية', en: 'Current Accounts' },
  reports: { ar: 'التقارير والتحليلات', en: 'Reports & Analytics' },
  'partner-owners': { ar: 'الملاك الشركاء', en: 'Partner Owners' },
  store: { ar: 'المتجر', en: 'Marketplace' },
  plans: { ar: 'الباقات', en: 'Plans' },
  partnerships: { ar: 'شراكات التنفيذ', en: 'Company Partnerships' },
  users: { ar: 'المستخدمين', en: 'Users' },
  'landing-cms': { ar: 'محتوى صفحة الهبوط', en: 'Landing Page Content' },
  onboarding: { ar: 'طلبات الاشتراك', en: 'Subscription Requests' },
  'contact-requests': { ar: 'طلبات التواصل', en: 'Contact Requests' },
  support: { ar: 'الدعم الفني', en: 'Support' },
  settings: { ar: 'الإعدادات العامة', en: 'General Settings' },
};

/** Named presets matching the approved document's shorthand (F/VCE/VE/VC/V/N)
 *  — what the /admin-roles editor offers per cell. Order matters: it's the
 *  select's option order, most-to-least permissive. */
export const ACTION_PRESETS: { key: string; actions: AdminAction[]; labelAr: string; labelEn: string }[] = [
  { key: 'F', actions: ['view', 'create', 'edit', 'delete'], labelAr: 'وصول كامل', labelEn: 'Full Access' },
  { key: 'VCE', actions: ['view', 'create', 'edit'], labelAr: 'قراءة وإضافة وتعديل', labelEn: 'View + Create + Edit' },
  { key: 'VE', actions: ['view', 'edit'], labelAr: 'قراءة وتعديل', labelEn: 'View + Edit' },
  { key: 'VC', actions: ['view', 'create'], labelAr: 'قراءة وإضافة', labelEn: 'View + Create' },
  { key: 'V', actions: ['view'], labelAr: 'قراءة فقط', labelEn: 'View only' },
  { key: 'N', actions: [], labelAr: 'لا وصول', labelEn: 'No Access' },
];

/** Which preset (if any) exactly matches this action set — 'CUSTOM' if none
 *  of the six named presets match (still a valid, savable state; just not
 *  one of the document's named shorthands). */
export function presetKeyFor(actions: AdminAction[]): string {
  const sorted = [...actions].sort().join(',');
  const hit = ACTION_PRESETS.find((p) => [...p.actions].sort().join(',') === sorted);
  return hit?.key ?? 'CUSTOM';
}

// Shorthand for readable matrix rows.
const F: AdminAction[] = ['view', 'create', 'edit', 'delete']; // Full Access
const VCE: AdminAction[] = ['view', 'create', 'edit'];
const VE: AdminAction[] = ['view', 'edit'];
const VC: AdminAction[] = ['view', 'create'];
const V: AdminAction[] = ['view'];
const N: AdminAction[] = []; // No Access

export type RoleMatrix = Record<AdminRole, Record<ModuleKey, AdminAction[]>>;

/**
 * The matrix itself — transcribed 1:1 from the approved permission document.
 * Every role must decide every module (pinned by the unit test), so a new
 * module can never silently default open or closed for a team role. This is
 * the migration's seed data and the fallback every JS bundle starts from
 * (see the PHASE 2 note above) — no longer the live source of truth once
 * role-matrix-store.ts has loaded the DB rows.
 */
export const DEFAULT_ADMIN_ROLE_MATRIX: RoleMatrix = {
  // Product Manager — قراءة أفقية شاملة بلا أي كتابة وبلا مالية.
  product: {
    dashboard: V, clients: V, bookings: V, properties: V,
    channels: V, tasks: V, calendar: V, locks: V, automations: V,
    financial: N, 'party-accounts': N, reports: V, 'partner-owners': N, store: V, plans: V,
    partnerships: V, users: V, 'landing-cms': V, onboarding: V, 'contact-requests': V,
    support: V, settings: N,
  },
  // Tech Lead — يملك الطبقة التقنية، معزول عن المالية.
  tech: {
    dashboard: V, clients: V, bookings: V, properties: V,
    channels: F, tasks: V, calendar: V, locks: VE, automations: F,
    financial: N, 'party-accounts': N, reports: V, 'partner-owners': N, store: V, plans: V,
    partnerships: V, users: VE, 'landing-cms': V, onboarding: V, 'contact-requests': N,
    support: VE, settings: F,
  },
  // UI/UX Designer — أضيق دور: CMS الهبوط كتابةً وقراءة داعمة فقط.
  design: {
    dashboard: V, clients: N, bookings: N, properties: V,
    channels: N, tasks: N, calendar: N, locks: N, automations: N,
    financial: N, 'party-accounts': N, reports: V, 'partner-owners': N, store: N, plans: N,
    partnerships: N, users: N, 'landing-cms': VCE, onboarding: N, 'contact-requests': N,
    support: N, settings: N,
  },
  // Marketing — يملك محتوى الهبوط ويقرأ قمع الاكتساب.
  marketing: {
    dashboard: V, clients: N, bookings: N, properties: N,
    channels: N, tasks: N, calendar: N, locks: N, automations: N,
    financial: N, 'party-accounts': N, reports: V, 'partner-owners': N, store: V, plans: V,
    partnerships: N, users: N, 'landing-cms': F, onboarding: V, 'contact-requests': V,
    support: N, settings: N,
  },
  // Sales & Partnerships — كتابة في أدوات الاستقطاب فقط.
  sales: {
    dashboard: V, clients: VCE, bookings: N, properties: V,
    channels: N, tasks: N, calendar: N, locks: N, automations: N,
    financial: N, 'party-accounts': N, reports: V, 'partner-owners': VC, store: N, plans: V,
    partnerships: V, users: N, 'landing-cms': N, onboarding: VE, 'contact-requests': VE,
    support: N, settings: N,
  },
  // Operations — استقلال تشغيلي كامل بلا مالية ولا إعدادات.
  operations: {
    dashboard: V, clients: V, bookings: VCE, properties: VE,
    channels: VCE, tasks: F, calendar: F, locks: F, automations: VCE,
    financial: N, 'party-accounts': N, reports: V, 'partner-owners': N, store: VE, plans: N,
    partnerships: V, users: N, 'landing-cms': N, onboarding: N, 'contact-requests': N,
    support: V, settings: N,
  },
  // Customer Support — قراءة ما يلزم للخدمة، والكتابة في وحدتيه فقط.
  support: {
    dashboard: V, clients: V, bookings: V, properties: V,
    channels: N, tasks: VC, calendar: V, locks: V, automations: N,
    financial: N, 'party-accounts': N, reports: N, 'partner-owners': N, store: V, plans: V,
    partnerships: N, users: V, 'landing-cms': N, onboarding: V, 'contact-requests': F,
    support: F, settings: N,
  },
  // Finance & Legal — يملك المالية بالكامل، صفر وصول تشغيلي وتقني.
  finance: {
    dashboard: V, clients: V, bookings: V, properties: V,
    channels: N, tasks: N, calendar: N, locks: N, automations: N,
    financial: F, 'party-accounts': F, reports: V, 'partner-owners': F, store: V, plans: VCE,
    partnerships: V, users: N, 'landing-cms': N, onboarding: V, 'contact-requests': N,
    support: N, settings: N,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Module → page routes
// ─────────────────────────────────────────────────────────────────────────────

/** Routes every admin-team role can always open (personal shell pages). The
 *  /settings PAGE is personal preferences for every user; the admin-only
 *  platform sections inside it are gated by the `settings` module's API
 *  prefixes (admin/settings/*), not by the page. */
export const SHARED_ROUTES: string[] = ['/settings'];

/**
 * Pages belonging to each module. A team role may open a page iff some module
 * containing it grants `view`. Pages of non-admin workspaces (/units,
 * /service-areas, /company-owners) are deliberately unmapped — they carry a
 * tenant company's own context and would be broken/leaky for a team member.
 */
export const MODULE_ROUTES: Record<ModuleKey, string[]> = {
  dashboard: ['/dashboard'],
  clients: ['/clients'],
  // Payment links are the booking's collection workflow (created from the
  // booking card since 2026-08-21), so their pages ride the bookings module.
  bookings: ['/bookings', '/payments', '/payment-logs'],
  properties: ['/properties', '/units/maintenance'],
  channels: ['/channels'],
  tasks: ['/tasks'],
  calendar: ['/calendar'],
  locks: ['/locks'],
  automations: ['/automations'],
  financial: ['/financial'],
  'party-accounts': ['/party-accounts'],
  reports: ['/reports'],
  'partner-owners': ['/owners'],
  store: ['/store'],
  plans: ['/plans'],
  partnerships: ['/company-partnerships'],
  users: ['/users'],
  'landing-cms': ['/landing-cms', '/changelog'],
  onboarding: ['/onboarding'],
  'contact-requests': ['/contact-requests'],
  support: ['/support'],
  settings: [], // no exclusive page — see SHARED_ROUTES note above
};

// ─────────────────────────────────────────────────────────────────────────────
// Module → API key prefixes (keys from API_PERMISSIONS in lib/api-permissions.ts)
// ─────────────────────────────────────────────────────────────────────────────
// Matched against the normalised API key (permissionKeyFor()). A key may
// appear under more than one module — access is the UNION: the role passes if
// ANY module containing the key grants the required action.

export const MODULE_APIS: Record<ModuleKey, string[]> = {
  dashboard: ['dashboard', 'admin/overview'],
  clients: ['companies'],
  bookings: ['bookings', 'payments', 'messages'],
  properties: ['properties', 'units'],
  channels: ['channels', 'channel-manager'],
  tasks: ['tasks', 'task-categories', 'maintenance'],
  calendar: ['calendar'],
  locks: ['locks', 'access-codes', 'access-logs'],
  automations: ['automations', 'whatsapp'],
  // owner-accounts / commission-rules / transfers are the MONEY side of the
  // partner-owners relationship (settlements, revenue splits, moving funds) —
  // they ride the financial module, NOT partner-owners, so Sales' create
  // grant on partner-owners (registering/recruiting) can never mint a
  // settlement or touch a commission rate (Separation of Duties).
  financial: ['transactions', 'finance/ledger', 'finance/adjustments', 'owner-accounts', 'commission-rules', 'transfers'],
  'party-accounts': ['finance/party-accounts'],
  reports: ['reports', 'admin/sales'],
  'partner-owners': ['owners'],
  store: ['products', 'orders'],
  plans: ['plans', 'subscription'],
  partnerships: ['company-partnerships'],
  users: ['users'],
  'landing-cms': ['landing-cms', 'site-content', 'changelog'],
  // The /onboarding page is powered by the companies collection (there is no
  // /api/onboarding route — the permission key is a page-only forward
  // declaration), so 'companies' rides here too: a role with onboarding view
  // can read the signup queue even without the clients module. Writes to
  // companies through this module require onboarding edit (Sales), which is
  // consistent with Sales' clients grant.
  onboarding: ['onboarding', 'trial-extension-requests', 'companies'],
  'contact-requests': ['contact-requests', 'contact'],
  support: ['support'],
  settings: ['admin/settings'],
};

/** API key prefixes every admin-team role may read — session/shell
 *  infrastructure, not module data. 'users' read stays here because the
 *  global hydrate() fetches the team list on every session load (the /users
 *  PAGE and all user writes remain matrix-gated). */
export const SHARED_API_READ: string[] = [
  'auth/',
  'auth',
  'notifications',
  'push-tokens',
  'companies/me',
  'users',
  'site-content',
  'account/bank',
];

/** API key prefixes every admin-team role may write (own-session concerns). */
export const SHARED_API_WRITE: string[] = [
  'auth/',
  'auth',
  'notifications',
  'push-tokens',
  // Own payout bank account (settings «الحساب البنكي») — a personal detail,
  // not module data, so every admin-team role may maintain their own.
  'account/bank',
];

// ─────────────────────────────────────────────────────────────────────────────
// Live matrix cache (server: refreshed from the DB; client: stays at default)
// ─────────────────────────────────────────────────────────────────────────────

// Backed by `globalThis`, NOT a plain module-scoped variable — Next.js
// compiles src/proxy.ts and each /api/* route into SEPARATE bundles, each
// with its OWN instance of this module. A plain `let liveMatrix` would give
// every bundle its own private copy, so a PUT to /api/admin/role-permissions
// (running in the route's bundle) could update ITS copy while src/proxy.ts's
// enforcement check (running in a DIFFERENT bundle) kept reading the stale
// one — verified live: without this, an edit took ~20–30s to reach proxy.ts,
// via nothing but its own independent periodic refresh, while every
// same-bundle read (e.g. GET /api/auth/me) reflected it instantly. Mirrors
// the well-known `globalThis.prisma` singleton pattern for the same reason:
// globalThis is the one thing every bundle in a running Node process shares.
declare global {
  // eslint-disable-next-line no-var
  var __vioraLiveRoleMatrix: RoleMatrix | undefined;
}

/** The matrix every check in this file actually reads. On the server this is
 *  kept fresh by role-matrix-store.ts (any bundle's write is visible to
 *  every other bundle immediately, via globalThis); in the browser it is
 *  always DEFAULT_ADMIN_ROLE_MATRIX (see the PHASE 2 note above) —
 *  client-side gating should prefer the *Access() variants below with a
 *  per-session snapshot instead of relying on this directly staying current. */
export function getRoleMatrix(): RoleMatrix {
  return globalThis.__vioraLiveRoleMatrix ?? DEFAULT_ADMIN_ROLE_MATRIX;
}

/** Server-only: replace the live cache (called after a DB load or a write to
 *  RolePermission). Never called from client code. */
export function setRoleMatrix(next: RoleMatrix): void {
  globalThis.__vioraLiveRoleMatrix = next;
}

/** A single role's row from the live matrix — what a session's `moduleAccess`
 *  snapshot is built from (see mapUser / the auth routes). */
export function computeModuleAccess(role: AdminRole): Record<ModuleKey, AdminAction[]> {
  return getRoleMatrix()[role];
}

// ─────────────────────────────────────────────────────────────────────────────
// Checks
// ─────────────────────────────────────────────────────────────────────────────

/** Does `key` start with any prefix in `prefixes`? (same semantics the
 *  departments module used, so existing prefix behaviour carries over). */
function matchesPrefix(key: string, prefixes: string[]): boolean {
  return prefixes.some((p) => key === p || key.startsWith(p + '/') || key.startsWith(p));
}

export function actionForMethod(method: string): AdminAction {
  if (method === 'GET' || method === 'HEAD') return 'view';
  if (method === 'POST') return 'create';
  if (method === 'DELETE') return 'delete';
  return 'edit'; // PUT / PATCH
}

/** Every module whose API prefixes match this key. */
function modulesForApiKey(key: string): ModuleKey[] {
  return MODULE_KEYS.filter((m) => matchesPrefix(key, MODULE_APIS[m]));
}

/** May an admin-team role open this page, per the live matrix? Fail-closed on
 *  unmapped paths. Server-side authority; see *FromAccess below for the
 *  client-safe, per-session variant. */
export function adminRoleCanRoute(role: AdminRole, path: string): boolean {
  return routeAllowedByAccess(getRoleMatrix()[role], path);
}

/**
 * May an admin-team role call this API endpoint with this method, per the
 * live matrix? Fail-closed: a key matching no shared prefix and no module is
 * denied. This is what proxy.ts actually enforces — the real security
 * boundary, always reading the freshest server-side cache.
 */
export function adminRoleCanApi(role: AdminRole, key: string, method: string): boolean {
  return apiAllowedByAccess(getRoleMatrix()[role], key, method);
}

/**
 * Same decision as adminRoleCanRoute, but sourced from an already-resolved
 * per-role module-access slice (a session's `moduleAccess`) instead of the
 * shared live cache. Client components (Sidebar/RouteGuard/Header) use this
 * with the snapshot the server attached to the current session, so their
 * gating reflects the LIVE matrix even though the module they import always
 * starts from DEFAULT_ADMIN_ROLE_MATRIX in the browser.
 */
export function routeAllowedByAccess(
  access: Record<ModuleKey, AdminAction[]>,
  path: string,
): boolean {
  if (SHARED_ROUTES.includes(path)) return true;
  return MODULE_KEYS.some((m) => MODULE_ROUTES[m].includes(path) && access[m].includes('view'));
}

/** Client-safe counterpart to adminRoleCanApi — not used for enforcement (the
 *  proxy is), but kept symmetric for any client code that needs the same
 *  read/write question (e.g. disabling a button before the request round-trip). */
export function apiAllowedByAccess(
  access: Record<ModuleKey, AdminAction[]>,
  key: string,
  method: string,
): boolean {
  const action = actionForMethod(method);
  if (action === 'view' && matchesPrefix(key, SHARED_API_READ)) return true;
  if (action !== 'view' && matchesPrefix(key, SHARED_API_WRITE)) return true;
  return MODULE_KEYS.some((m) => matchesPrefix(key, MODULE_APIS[m]) && access[m].includes(action));
}

// ─────────────────────────────────────────────────────────────────────────────
// Metadata (labels, colours — same shape as roleConfig / old departmentConfig)
// ─────────────────────────────────────────────────────────────────────────────

export const adminRoleConfig: Record<
  AdminRole,
  { labelAr: string; labelEn: string; color: string; descAr: string }
> = {
  product: {
    labelAr: 'مدير المنتج',
    labelEn: 'Product Manager',
    color: 'bg-blue-100 text-blue-700',
    descAr: 'قراءة شاملة لمتابعة أداء المنتج دون أي تعديل',
  },
  tech: {
    labelAr: 'التقنية والتطوير',
    labelEn: 'Tech Lead',
    color: 'bg-slate-100 text-slate-700',
    descAr: 'التكاملات والأتمتة والإعدادات التقنية',
  },
  design: {
    labelAr: 'التصميم',
    labelEn: 'UI/UX Designer',
    color: 'bg-pink-100 text-pink-700',
    descAr: 'محتوى صفحة الهبوط والواجهات المرئية',
  },
  marketing: {
    labelAr: 'التسويق',
    labelEn: 'Marketing',
    color: 'bg-orange-100 text-orange-700',
    descAr: 'المحتوى التسويقي وقمع الاكتساب',
  },
  sales: {
    labelAr: 'المبيعات والشراكات',
    labelEn: 'Sales & Partnerships',
    color: 'bg-amber-100 text-amber-700',
    descAr: 'استقطاب الشركات والملاك وطلبات الاشتراك والتواصل',
  },
  operations: {
    labelAr: 'التشغيل',
    labelEn: 'Operations',
    color: 'bg-teal-100 text-teal-700',
    descAr: 'الحجوزات والمهام والتقويم والأقفال الذكية',
  },
  support: {
    labelAr: 'خدمة العملاء',
    labelEn: 'Customer Support',
    color: 'bg-purple-100 text-purple-700',
    descAr: 'التذاكر وطلبات التواصل ومتابعة الحجوزات للخدمة',
  },
  finance: {
    labelAr: 'المالية والقانونية',
    labelEn: 'Finance & Legal',
    color: 'bg-emerald-100 text-emerald-700',
    descAr: 'التقارير المالية والحسابات والملاك الشركاء والباقات',
  },
};
