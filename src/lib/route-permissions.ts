import { UserRole, AdminRole } from '@/types';
import { adminRoleCanRoute, routeAllowedByAccess, type ModuleKey, type AdminAction } from '@/lib/admin-roles';

/**
 * Single source of truth for PAGE-LEVEL access control.
 *
 * The Sidebar uses this to decide which links to *show*, and the RouteGuard
 * component uses it to decide which pages a role may actually *open* (defense
 * against someone navigating directly by URL). Keeping both in one map means
 * the visible navigation and the enforced access can never drift apart.
 *
 * `admin` is treated as a super-role that may open everything, so it does not
 * need to be listed explicitly in every entry (but listing it is harmless).
 */
export interface RouteAccess {
  /** Pathname of the page, e.g. '/financial'. */
  href: string;
  /** Arabic label (used by the sidebar nav). */
  labelAr: string;
  /** English label — shown when the user picks English in Settings. */
  labelEn: string;
  /** Roles allowed to open this page. `admin` always passes regardless. */
  roles: UserRole[];
}

export const ROUTE_ACCESS: Record<string, RouteAccess> = {
  // NOTE on the OPERATOR (Operating Company) scope:
  // The operator's workspace covers the modules it needs to run daily operations
  // for its assigned units: Dashboard, Properties (units are managed inline
  // there), Bookings, Operational Tasks, Maintenance, and (operational)
  // Reports. Per the expanded operator
  // spec it now ALSO gets its own self-service modules — Payments, Automation,
  // Marketplace (store), Support, and Settings — so the operating company can
  // manage its billing, workflow automation, procurement, support tickets, and
  // account preferences. It is still intentionally NOT granted the platform-only
  // modules (owners, channels, financial, users).
  //
  // NOTE on '/locks' (الأقفال الذكية): like '/company-owners' above, this is
  // the SAME page shared with admin rather than a separate operator route —
  // an operator sees only the smart locks on units inside their own company's
  // properties. Server-side enforced via smartLockWhere/accessCodeWhere/
  // accessLogWhere (lib/auth/scope.ts), applied to every /api/locks,
  // /api/access-codes and /api/access-logs route, plus a per-row ownership
  // check on every single-resource route (including the physical-door
  // /api/locks/[id]/unlock action) — so an operator's role-level access here
  // can never surface or mutate another company's locks. TTLock provider
  // credentials remain a single global/admin-configured account either way.
  //
  // NOTE on the MAINTENANCE SUPERVISOR scope:
  // The maintenance supervisor's sidebar is intentionally focused on the tools
  // needed for day-to-day maintenance work only:
  //   • Operational Tasks (/tasks — shown as "الصيانة", see routeLabel)
  //   • Units (/units — to follow unit status)
  //   • Support (/support)          • Settings (/settings)
  // Everything else (dashboard, reservations, properties, reports, payments,
  // automation, store, users, and all platform-only modules) is intentionally
  // withheld to keep the workspace uncluttered. Its per-record task visibility
  // remains narrowed by `taskWhere` (only tasks it created or approved).
  //
  // NOTE on '/company-owners' (الملاك الشركاء): unlike the admin's platform-
  // wide '/owners' (which lists every owner across every tenant and stays
  // admin-only), this is a NARROW, company-scoped view — the owners partnered
  // with THIS operator's own company and what it owes them — so it is safe to
  // grant to 'operator' without breaking the platform-only restriction above.
  // Server-side enforced the same way: GET /api/companies/[id]/owners only
  // ever lets an operator read where scope.companyId === id.
  //
  // NOTE on the CLEANING SUPERVISOR scope:
  // The cleaning supervisor's sidebar is deliberately narrower than the
  // maintenance supervisor's — it manages `cleaning`-type tasks only (see
  // managesTaskType() in lib/task-permissions.ts). Its task list is narrowed to
  // cleaning work by taskWhere, so the merged workspace shows it no maintenance
  // tickets (client request 2026-08-16: remove maintenance from the cleaning
  // supervisor's view entirely rather than leave a read-only
  // "linked requests" view):
  //   • Operational Tasks (/tasks)  • Units (/units — to follow unit status)
  //   • Support (/support)          • Settings (/settings)
  // All other modules (dashboard, reservations, properties, reports, payments,
  // automation, store, users, and platform-only modules) are withheld. Its
  // per-record task visibility remains narrowed by `taskWhere` (only tasks it
  // created or approved).
  //
  // NOTE on the OWNER scope (client rule, 2026-08-20 — «تبسيط كامل»):
  // An owner is a passive beneficiary of an operating company, not an operator
  // of anything. Their whole workspace is:
  //   • /dashboard — «أنت تابع لشركة التشغيل: X» + a simplified له/عليه balance
  //   • /reports, /financial, /party-accounts — the money owed to and by them
  //   • /support, /settings — account utilities (password, language, tickets):
  //     they are not operations, so every role keeps them.
  // Everything operational (bookings, properties, units, calendar, payments,
  // store) was removed from the owner's nav on this date. That deliberately
  // retires the 2026-08-07 owner-self-service property flow: registering a
  // property or moving it to another operating company is now operator/admin
  // work (mirrored server-side in api-permissions 'properties*'/'units*').
  '/dashboard':  { href: '/dashboard',  labelAr: 'لوحة التحكم', labelEn: 'Dashboard',     roles: ['admin', 'operator', 'owner'] },
  // 2026-08-20: owners removed — the backing GET /api/companies is the
  // UNSCOPED admin onboarding list (contact emails, CR/VAT numbers, admin
  // notes). An owner's workspace is reports + financials + their own data;
  // the operator picker they actually need lives on /properties via the
  // minimal /api/companies/operators route.
  '/clients':    { href: '/clients',    labelAr: 'شركات التشغيل', labelEn: 'Operating Companies', roles: ['admin'] },
  '/bookings':   { href: '/bookings',   labelAr: 'الحجوزات', labelEn: 'Bookings',        roles: ['admin', 'operator'] },
  '/properties': { href: '/properties', labelAr: 'العقارات', labelEn: 'Properties',        roles: ['admin', 'operator'] },
  // The operator<->executor-company handshake (see CompanyPartnership in the
  // schema) — required before an operator can create a cleaning/maintenance
  // task with that executor company. Cleaning/maintenance supervisors use
  // this page to review/respond to incoming requests; operators use it to
  // browse the partner directory and send requests.
  '/company-partnerships': { href: '/company-partnerships', labelAr: 'شراكات التنفيذ', labelEn: 'Company Partnerships', roles: ['admin', 'operator', 'cleaning_supervisor', 'maintenance_supervisor'] },
  // Self-service: a cleaning/maintenance company declares which cities (and,
  // per city, which neighborhoods) it serves — read by the operator's
  // '/company-partnerships' directory filter. No admin/operator entry: this
  // is the executor company's own profile data, not something an operator
  // manages on its behalf (root admin still bypasses via canAccessRoute).
  '/service-areas': { href: '/service-areas', labelAr: 'مناطق الخدمة', labelEn: 'Service Areas', roles: ['cleaning_supervisor', 'maintenance_supervisor'] },
  // Units directory (client request 2026-08-18: fold into Properties — admin/
  // operator/owner already get full unit CRUD from the property detail page's
  // expandable unit list, so a separate portfolio-wide units page added a dead
  // end with no unique action for them). Cleaning/maintenance supervisors keep
  // it as-is: it's their ONLY unit view, since they have no '/properties'
  // access at all (see the CLEANING/MAINTENANCE SUPERVISOR notes above).
  '/units':      { href: '/units',      labelAr: 'الوحدات', labelEn: 'Units',         roles: ['maintenance_supervisor', 'cleaning_supervisor'] },
  // Not in ROUTE_ORDER (no sidebar entry) — reused only by the unit
  // maintenance sub-page's RouteGuard override (see units/[id]/maintenance/
  // page.tsx) so admin/operator keep reaching it via the Properties page's
  // unit rows, while supervisors keep reaching it via '/units' above.
  // (Owner dropped 2026-08-20 with the rest of the operational modules.)
  '/units/maintenance': { href: '/units/maintenance', labelAr: 'صيانة الوحدة', labelEn: 'Unit Maintenance', roles: ['admin', 'operator', 'maintenance_supervisor', 'cleaning_supervisor'] },
  '/owners':     { href: '/owners',     labelAr: 'الملاك والمستثمرون', labelEn: 'Owners & Investors', roles: ['admin'] },
  '/company-owners': { href: '/company-owners', labelAr: 'الملاك الشركاء', labelEn: 'Partnered Owners', roles: ['operator'] },
  '/channels':   { href: '/channels',   labelAr: 'تزامن القنوات', labelEn: 'Channel Sync',   roles: ['admin'] },
  // '/maintenance' was retired 2026-08-22 and merged into '/tasks' — it was the
  // same Task model, the same permission helpers and the same dialogs, just an
  // older card grid filtered to type='maintenance'. The workspace's own type
  // filter (plus the new fault filter) covers it, so maintenance_worker — the
  // one role that lived exclusively on that page — is granted '/tasks' here.
  // The old path survives as a redirect stub for stored notification links.
  '/tasks':      { href: '/tasks',      labelAr: 'مهام التشغيل', labelEn: 'Operations Tasks',    roles: ['admin', 'operator', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] },
  '/calendar':   { href: '/calendar',   labelAr: 'التقويم التشغيلي', labelEn: 'Operations Calendar', roles: ['admin', 'operator', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] },
  '/financial':  { href: '/financial',  labelAr: 'التقارير المالية', labelEn: 'Financial Reports', roles: ['admin', 'owner'] },
  '/party-accounts': { href: '/party-accounts', labelAr: 'الحسابات الجارية', labelEn: 'Current Accounts', roles: ['admin', 'owner'] },
  '/reports':    { href: '/reports',    labelAr: 'التقارير والتحليلات', labelEn: 'Reports & Analytics', roles: ['admin', 'operator', 'owner'] },
  // 2026-08-21: the "المدفوعات" sidebar module was retired — payment links
  // are created from the booking card (one live link per booking) and the
  // log moved to '/payment-logs' (سجلات الدفع), reached from Settings rather
  // than the sidebar (deliberately NOT in ROUTE_ORDER, like '/owners').
  // '/payments' stays registered only for its redirect to the new page.
  '/payments':   { href: '/payments',   labelAr: 'المدفوعات', labelEn: 'Payments',        roles: ['admin', 'operator'] },
  '/payment-logs': { href: '/payment-logs', labelAr: 'سجلات الدفع', labelEn: 'Payment Logs', roles: ['admin', 'operator'] },
  '/locks':      { href: '/locks',      labelAr: 'الأقفال الذكية', labelEn: 'Smart Locks',   roles: ['admin', 'operator'] },
  // 2026-08-20: owners removed — automation rules/logs are the operating
  // company's internal machinery (mirrored in api-permissions 'automations*').
  '/automations':{ href: '/automations',labelAr: 'الأتمتة', labelEn: 'Automation',          roles: ['admin', 'operator'] },
  // 2026-08-22: cleaning_supervisor/cleaning_worker granted access — the
  // Store's "الطلبات" tab is now how a cleaning company requests supplies
  // (order-request workflow, no payment; see api-permissions 'orders').
  // 2026-08-24: the supplier role was removed — the catalogue is now
  // admin-managed (add/edit/delete). Operators and cleaning crews browse and
  // order only; the manage actions themselves are gated in api-permissions
  // 'products'/'products/[id]', not by route access.
  '/store':      { href: '/store',      labelAr: 'المتجر', labelEn: 'Marketplace',           roles: ['admin', 'operator', 'cleaning_supervisor', 'cleaning_worker'] },
  // Kept in sync with USERS_PAGE_ROLES in src/app/(dashboard)/users/page.tsx —
  // operators and cleaning/maintenance supervisors use this same page (scoped
  // to their own team) to add their workers ("إضافة عامل").
  '/users':      { href: '/users',      labelAr: 'المستخدمين', labelEn: 'Users',      roles: ['admin', 'operator', 'cleaning_supervisor', 'maintenance_supervisor'] },
  '/plans':      { href: '/plans',      labelAr: 'الباقات', labelEn: 'Plans',          roles: ['admin'] },
  '/landing-cms':{ href: '/landing-cms',labelAr: 'محتوى صفحة الهبوط', labelEn: 'Landing Page Content', roles: ['admin'] },
  '/changelog':  { href: '/changelog',  labelAr: 'سجل التحديثات', labelEn: 'Changelog', roles: ['admin'] },
  '/onboarding': { href: '/onboarding', labelAr: 'طلبات الاشتراك', labelEn: 'Subscription Requests', roles: ['admin'] },
  '/contact-requests': { href: '/contact-requests', labelAr: 'طلبات التواصل', labelEn: 'Contact Requests', roles: ['admin'] },
  '/support':    { href: '/support',    labelAr: 'الدعم الفني', labelEn: 'Support',     roles: ['admin', 'operator', 'owner', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] },
  '/settings':   { href: '/settings',   labelAr: 'الإعدادات', labelEn: 'Settings',       roles: ['admin', 'operator', 'owner', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'] },
  // RBAC matrix editor (Phase 2, 2026-08-24) — NOT one of the 22 business
  // modules, so it carries no MODULE_ROUTES entry in lib/admin-roles.ts.
  // roles:['admin'] here matches every other admin-only page, but
  // canAccessRoute's admin branch means this is effectively ROOT-ADMIN-ONLY:
  // a team member (adminRole set) hits adminRoleCanRoute()/routeAllowedByAccess(),
  // which denies (fail-closed) any path unmapped to a module — exactly the
  // "only the CEO may edit the permission structure itself" rule the design
  // called for, with zero extra gating code needed.
  '/admin-roles': { href: '/admin-roles', labelAr: 'صلاحيات الفريق', labelEn: 'Team Permissions', roles: ['admin'] },
};

/**
 * Ordered list for the sidebar (preserves nav order).
 *
 * '/clients' (شركات التشغيل — Operations Companies) IS listed here so it appears
 * as a first-class sidebar entry for the roles allowed to open it (admin/owner);
 * its visibility is governed entirely by ROUTE_ACCESS['/clients'].roles via
 * canAccessRoute, so the sidebar and RouteGuard never drift.
 *
 * NOTE: '/owners' (الملاك) is intentionally NOT listed here. It is reached from
 * a role filter inside the unified Users page (إدارة المستخدمين) rather than as
 * a standalone sidebar entry, to avoid duplicating what the Users page already
 * lists. The route still exists in ROUTE_ACCESS above so its detailed portfolio
 * page remains openable via deep links from the Users page.
 */
export const ROUTE_ORDER: string[] = [
  '/dashboard',
  '/clients',
  '/bookings',
  '/properties',
  '/company-partnerships',
  '/service-areas',
  '/units',
  '/channels',
  '/tasks',
  '/calendar',
  '/financial',
  '/party-accounts',
  '/reports',
  '/company-owners',
  '/locks',
  '/automations',
  '/store',
  '/users',
  '/plans',
  '/landing-cms',
  '/onboarding',
  '/contact-requests',
  '/support',
  '/settings',
  '/admin-roles',
  '/changelog',
];

/**
 * May this role open this path?
 *
 * - Root admin / CEO (role = 'admin', adminRole = null/undefined): always
 *   passes — full access to everything, current and future.
 * - Admin-team member (role = 'admin', adminRole set): may only open pages of
 *   modules their matrix row grants `view` on. When the caller passes
 *   `moduleAccess` (the session's live per-role snapshot — see
 *   User.moduleAccess, computed server-side by lib/admin-roles.ts
 *   computeModuleAccess()), that snapshot decides it, so a CEO edit to the
 *   matrix reflects here on the next hydrate/login without a redeploy. With
 *   no snapshot (moduleAccess undefined), falls back to the matrix baked into
 *   this JS bundle at build time (adminRoleCanRoute) — a reasonable default
 *   for any caller that hasn't threaded the snapshot through yet.
 * - Other roles: checked against ROUTE_ACCESS as before.
 * - Unknown paths (not in the map): allowed for non-admin roles (utility pages
 *   are not accidentally locked out), but DENIED for admin-team members
 *   (fail-closed — a new page without a module assignment is invisible).
 */
export function canAccessRoute(
  role: UserRole | undefined,
  path: string,
  adminRole?: AdminRole | null,
  moduleAccess?: Partial<Record<ModuleKey, AdminAction[]>>,
): boolean {
  if (!role) return false;
  if (role === 'admin') {
    // Root admin / CEO — no restriction.
    if (!adminRole) return true;
    // Admin-team member — restricted by the role matrix (live snapshot when
    // available, the bundled default otherwise).
    return moduleAccess
      ? routeAllowedByAccess(moduleAccess as Record<ModuleKey, AdminAction[]>, path)
      : adminRoleCanRoute(adminRole, path);
  }
  const entry = ROUTE_ACCESS[path];
  if (!entry) return true; // not a gated page
  return entry.roles.includes(role);
}

/**
 * Preferred landing page per role, for roles that should NOT default to the
 * first ROUTE_ORDER entry. Cleaning/maintenance supervisors live on their work
 * pages rather than a generic list, so we send them straight there on login.
 */
const PREFERRED_LANDING: Partial<Record<UserRole, string>> = {
  // Maintenance crews used to land on '/maintenance'; since that page was
  // merged into the task workspace they land on the same page as everyone
  // else — where the nav calls it "الصيانة" for them (see routeLabel).
  maintenance_supervisor: '/tasks',
  maintenance_worker: '/tasks',
  cleaning_supervisor: '/tasks',
  cleaning_worker: '/tasks',
};

/**
 * The best "home" page for a role after login.
 *
 * Not every role can open `/dashboard` (cleaning/maintenance crews live on
 * their task pages instead). We first honour a role-specific preferred
 * landing page (when the role may actually open it), then fall back to the
 * first page in ROUTE_ORDER that the role is allowed to open, so a user is
 * never dropped on an "access denied" screen. `admin` always lands on /dashboard.
 */
export function landingRouteForRole(
  role: UserRole | undefined,
  adminRole?: AdminRole | null,
  moduleAccess?: Partial<Record<ModuleKey, AdminAction[]>>,
): string {
  if (!role) return '/login';
  if (canAccessRoute(role, '/dashboard', adminRole, moduleAccess)) return '/dashboard';
  const preferred = PREFERRED_LANDING[role];
  if (preferred && canAccessRoute(role, preferred, adminRole, moduleAccess)) return preferred;
  const first = ROUTE_ORDER.find((path) => canAccessRoute(role, path, adminRole, moduleAccess));
  return first ?? '/settings';
}

/**
 * Sidebar label for a route in the user's chosen interface language.
 * Falls back to Arabic (the source language) for any route without an
 * English label yet, so the nav is never blank.
 */
export function routeLabel(href: string, language: 'ar' | 'en', role?: UserRole): string {
  // An operating company's (or a cleaning/maintenance company's) "users" are
  // its own staff accounts ("العمال" — see (dashboard)/users/page.tsx), so
  // the nav calls the page that.
  if (
    href === '/users' &&
    (role === 'operator' || role === 'cleaning_supervisor' || role === 'maintenance_supervisor')
  ) {
    return language === 'en' ? 'Workers' : 'العمال';
  }
  // A maintenance crew's whole workload IS maintenance (taskWhere scopes them
  // to their own company's tickets), so for them the merged task workspace
  // keeps the name of the page it replaced rather than reading as a generic
  // list — this is what took the place of a second, duplicate sidebar entry
  // pointing at '/tasks?type=maintenance'.
  if (href === '/tasks' && (role === 'maintenance_supervisor' || role === 'maintenance_worker')) {
    return language === 'en' ? 'Maintenance' : 'الصيانة';
  }
  const entry = ROUTE_ACCESS[href];
  if (!entry) return href;
  return (language === 'en' ? entry.labelEn : entry.labelAr) || entry.labelAr;
}
