// VIORA — API-LEVEL access control (the server-side twin of ROUTE_ACCESS).
//
// ROUTE_ACCESS (lib/route-permissions.ts) decides which PAGES a role may open.
// That is a UI concern and is trivially bypassed by calling the API directly.
// This map is the SERVER-side authority: which roles may read, and which may
// write, each API resource.
//
// WHY THIS EXISTS: auth was enforced per-route with no shared contract, and the
// collection routes drifted from the item routes — `GET /api/users` returned 401
// while `PATCH /api/users/:id` happily promoted any caller to admin, and
// `POST /api/locks/:id/unlock` opened a physical door for anyone who could
// reach it. Verified by live request on 2026-07-24. A single declarative table
// makes "who may do this?" reviewable in one place instead of 95.
//
// DERIVATION: the `read` roles mirror the page-level ROUTE_ACCESS entry for the
// matching module, so the API cannot be more permissive than the sidebar
// implies. The `write` roles are then narrowed by hand, because *viewing* a
// module is not the same as *mutating* it (a cleaning worker sees /tasks but
// must never delete one).
//
// Tenant isolation is a SEPARATE, complementary concern: passing this check
// says "your role may touch this resource type", not "you may touch THIS row".
// Row scoping stays with lib/auth/scope.ts. Both must be applied.

import type { UserRole, AdminRole } from '@/types';
import { adminRoleCanApi } from '@/lib/admin-roles';

/** Every non-admin role. `admin` is a super-role and always passes. */
const ALL: UserRole[] = [
  'operator', 'owner',
  'cleaning_supervisor', 'cleaning_worker',
  'maintenance_supervisor', 'maintenance_worker',
];

const OPS: UserRole[] = [
  'operator', 'cleaning_supervisor', 'cleaning_worker',
  'maintenance_supervisor', 'maintenance_worker',
];

/**
 * Property/unit reads: the operator's own side plus the crew, who need to know
 * which building and apartment a task refers to. `unitWhere()` / `propertyWhere()`
 * limit an executor to the rows their own visible tasks point at, so this grants
 * a location label — not the operator's catalogue.
 */
const OPS_READ_UNITS: UserRole[] = ['operator', 'owner', ...OPS];

/** Only the platform admin. Expressed as [] because admin bypasses the check. */
const ADMIN_ONLY: UserRole[] = [];

/**
 * The manager roles a company gets on activation (see lib/onboarding/activate.ts):
 * one top role per company type. They own their company's billing/subscription.
 * Exported for reuse by client components that need the same check (e.g.
 * TrialExpiredScreen deciding who sees the subscribe/extend actions).
 *
 * `owner` is deliberately NOT here (2026-08-24): an owner is a passive
 * beneficiary of an operating company, not a paying tenant — the operator
 * pays. An owner never had a REAL billing company; the legacy per-owner
 * "billing shell" (lib/subscriptions/owner-billing.ts) was retired, and this
 * list is what kept routing owners into the subscribe/extend/payment flows,
 * so removing it here is what actually closes that off (see TrialExpiredScreen).
 */
export const COMPANY_MANAGERS: UserRole[] = [
  'operator', 'cleaning_supervisor', 'maintenance_supervisor',
];

export interface ApiPermission {
  /** Roles that may perform GET. Admin always may. */
  read: UserRole[];
  /** Roles that may perform POST/PUT/PATCH/DELETE. Admin always may. */
  write: UserRole[];
  /**
   * Callers that are not user sessions at all:
   *   'public'    — deliberately anonymous (login, public iCal feed)
   *   'signature' — verified by an HMAC/provider signature
   *   'cron'      — verified by CRON_SECRET
   * When set, the role lists are ignored.
   */
  machine?: 'public' | 'signature' | 'cron';
  /**
   * Anonymous GET/HEAD is allowed (auth is skipped for reads), while writes
   * still go through the role check. Used for resources that are public to
   * *read* but admin to *mutate* — e.g. the plan catalogue on the marketing
   * site. The handler must itself scope what an anonymous reader sees.
   */
  publicRead?: true;
  /**
   * Anonymous POST/PUT/PATCH/DELETE is allowed (auth is skipped for writes),
   * while GET still goes through the role check. Used for public submissions —
   * e.g. a prospect POSTing its own company registration. The handler owns all
   * input validation for anonymous callers.
   */
  publicWrite?: true;
  /**
   * An action endpoint: it performs a side effect and exposes no GET, so
   * `read` is meaningless and intentionally left empty. Without this flag such
   * an entry trips the "whoever may write may also read" invariant.
   */
  action?: true;
  /** Why this entry is shaped the way it is. Required for anything unusual. */
  note?: string;
}

/**
 * Keyed by API path relative to /api, with `[param]` kept literal.
 * Longest-prefix match wins, so 'locks/[id]/unlock' overrides 'locks'.
 */
export const API_PERMISSIONS: Record<string, ApiPermission> = {
  // ---------- machine / public ----------
  'auth/request-otp': { read: [], write: [], machine: 'public', note: 'login entry point' },
  'auth/verify-otp': { read: [], write: [], machine: 'public', note: 'login entry point' },
  'auth/logout': { read: [], write: [], machine: 'public', note: 'clears own cookie only' },
  'auth/dev-mode': { read: [], write: [], machine: 'public', note: 'anonymous dev-mode probe for the login UI; side-effect free' },
  'auth/me': { read: [], write: [], machine: 'public', note: 'session probe — must be reachable before auth is known; the handler returns the caller’s own session or 401 when anonymous' },
  'auth/impersonate': { read: [], write: ['operator'], action: true, note: '"Login As" (POST starts, DELETE stops). Admin: any active user (the دخول button on /users). Operator: ONLY an owner its own company manages (دخول كحساب المالك on /company-owners, 2026-08-20) — the handler enforces the 3-source owner-membership union (ownerBelongsToCompany) and getRequestScope re-validates it on every subsequent request. The proxy resolves the role from the raw viora_session cookie (resolveSessionUser), never the impersonation cookie, so this always checks the REAL underlying session and DELETE (return to my account) can never be locked out mid-impersonation; department admins get this via the shared "auth/" write prefix below' },
  'health': { read: [], write: [], machine: 'public', note: 'deployment version probe; version/builtAt are anonymous, commit + live email/SMS/WhatsApp provider status require ?secret=CRON_SECRET' },
  'contact': { read: [], write: [], machine: 'public', note: 'marketing contact form' },
  'ical/[unitId]': { read: [], write: [], machine: 'public', note: 'OTAs fetch this feed anonymously' },
  'channels/webhook/[platform]': { read: [], write: [], machine: 'signature', note: 'HMAC-verified channel callback' },
  'payments/webhook': { read: [], write: [], machine: 'signature', note: 'payment provider callback — MUST verify the provider signature' },
  'payments/[id]/public-status': { read: [], write: [], machine: 'public', note: 'guest-facing /pay/success polling after a Tap redirect (no session at that point); the handler returns ONLY {status}, never amount/guest/booking details, since the id is reachable by anyone who has it from the URL' },
  'whatsapp/inbound': { read: [], write: [], machine: 'signature', note: 'WhatsApp provider callback — MUST verify the provider signature' },
  'channel-manager/channex/webhook': { read: [], write: [], machine: 'signature', note: 'Channex booking-event callback — verified via a shared secret header (no HMAC scheme on Channex\'s side)' },
  'channels/sync/all': { read: [], write: [], machine: 'cron' },
  'channels/push/all': { read: [], write: [], machine: 'cron' },
  'automations/cron': { read: [], write: [], machine: 'cron' },
  'subscriptions/cron/charge': { read: [], write: [], machine: 'cron', note: 'daily sweep; suspends subscriptions whose period lapsed without a manual renewal payment' },

  // ---------- platform administration (admin only) ----------
  'account/bank': {
    read: ['operator', 'owner', 'cleaning_supervisor', 'maintenance_supervisor'],
    write: ['operator', 'owner', 'cleaning_supervisor', 'maintenance_supervisor'],
    note: 'the caller\'s OWN payout bank account («الحساب البنكي» on /settings), read at settlement time. Every role EXCEPT cleaning_worker/maintenance_worker — crew have no financial dealings with the platform, so their exclusion here is the product rule, not an oversight. Admin passes by bypass; admin-team members via the SHARED_API_* prefixes in lib/admin-roles.ts (own-session concern, not module data). The handler only ever touches the session user\'s row.',
  },
  'users': {
    read: ['operator', 'cleaning_supervisor', 'maintenance_supervisor'],
    write: ['operator', 'cleaning_supervisor', 'maintenance_supervisor'],
    note: 'Intentionally looser than the /users PAGE (admin-only): this collection also backs the operator/supervisor "manage my team" flow and the global hydrate() (api.getUsers() on every session load). The handler (users/route.ts) is the real authority — it enforces MANAGER_ROLES + canAssignRole() and tenant-scopes the result. users/[id] below stays admin-only (the privilege-escalation surface).',
  },
  'users/[id]': {
    read: ADMIN_ONLY, write: ['operator'], action: true,
    note: 'PATCH/DELETE only — no GET handler exists. role + companyId are privilege-bearing fields, so the handler keeps PATCH/DELETE admin-only EXCEPT an operator editing the contact fields / isActive of an owner its own company manages (managedByCompanyId — the operator-exclusive owner model) or editing/deleting a staff account of its own company ("العمال": role operator, same companyId, never itself).',
  },
  'plans': { read: ADMIN_ONLY, write: ADMIN_ONLY, publicRead: true, note: 'the plan catalogue is public to read (marketing site + /register); the handler returns only visible plans to anonymous callers. Writes stay admin-only.' },
  'plans/[id]': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'admin/overview': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'admin/overview/accounts': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'admin/sales': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'per-employee sales breakdown; handler applies further dept scoping' },
  'admin/role-permissions': {
    read: ADMIN_ONLY, write: ADMIN_ONLY,
    note: 'RBAC matrix editor (Phase 2, 2026-08-24) — root-admin/CEO only. Deliberately unmapped in every admin-roles.ts MODULE_APIS list, so an admin-team caller is denied by adminRoleCanApi() before the handler\'s own scope.adminRole check even runs.',
  },
  'admin/role-permissions/[role]/[module]': {
    read: ADMIN_ONLY, write: ADMIN_ONLY,
    note: 'PUT only — edits one matrix cell; same root-admin-only posture as the collection above.',
  },
  'admin/settings/admin-fee': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'sets the platform administrative fee rate charged on every transaction' },
  'admin/settings/channex': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'holds integration credentials' },
  'admin/settings/diagnostics': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'reveals which settings come from the DB vs env; DELETE resets a setting back to its env default' },
  'admin/settings/email': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'holds outbound email provider credentials (Resend/SMTP)' },
  'admin/settings/payments': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'holds live payment-gateway credentials (Tap secret key)' },
  'admin/settings/otp-mode': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'controls login security' },
  'admin/settings/ttlock': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'holds lock-provider credentials' },
  'admin/settings/ttlock/locks': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'live lookup of every lock under the configured TTLock account, for finding lockId without leaving VIORA' },
  'admin/settings/whatsapp': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'holds messaging credentials' },
  'admin/settings/whatsapp-templates': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'per-case WhatsApp message templates (backed by hidden system AutomationRule rows)' },
  'site-content': { read: ALL, write: ADMIN_ONLY, note: 'landing copy is public to read' },
  'landing-cms': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'changelog': { read: ALL, write: ADMIN_ONLY },
  'changelog/notify': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'sends mail to every subscriber' },
  'changelog/test': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'changelog/subscribers': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'changelog/subscribers/[id]': { read: ADMIN_ONLY, write: ADMIN_ONLY },

  // ---------- smart locks (admin + operator, company-scoped) ----------
  // /locks is shared with 'operator' (see ROUTE_ACCESS note). Row scoping is
  // enforced by smartLockWhere/accessCodeWhere/accessLogWhere (lib/auth/scope.ts)
  // plus a findFirst+mergeWhere ownership check on every single-resource route,
  // so an operator's role-level access here only ever surfaces/mutates locks,
  // codes and logs under their own companyId. TTLock credentials themselves
  // (admin/settings/ttlock above) stay admin-only/global regardless.
  'locks': { read: ['operator'], write: ['operator'] },
  'locks/[id]': { read: ['operator'], write: ['operator'] },
  'locks/[id]/logs': { read: ['operator'], write: ADMIN_ONLY },
  'locks/[id]/unlock': {
    read: ADMIN_ONLY, write: ['operator'], action: true,
    note: 'POST-only. OPENS A PHYSICAL DOOR. actorName comes from the session, never the request body, so the audit trail cannot be forged. Row-scoped via smartLockWhere() so an operator may only unlock a lock under their own companyId.',
  },
  'locks/status': { read: ['operator'], write: ADMIN_ONLY, note: 'no per-row data — just the active provider name/live flag' },
  'access-codes': { read: ['operator'], write: ['operator'], note: 'guest door codes; row-scoped via accessCodeWhere()' },
  'access-codes/[id]': {
    read: ADMIN_ONLY, write: ['operator'], action: true,
    note: 'DELETE only (revoke) — no GET handler exists, so read is meaningless here. Row-scoped via accessCodeWhere() so an operator may only revoke a code under their own companyId.',
  },
  'access-logs': { read: ['operator'], write: ADMIN_ONLY, note: 'physical access history; row-scoped via accessLogWhere()' },

  // ---------- channel sync (admin only — /channels is admin-only) ----------
  'channels/sync': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'channels/push': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'channel-manager/listings': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'channel-manager/publish': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'channel-manager/status': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'channel-manager/channex/full-sync': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'triggers the Channex 500-day full-sync (PMS certification Test Case #1)' },
  'channel-manager/channex/sync-worker': { read: [], write: [], machine: 'cron', note: 'drains the Channex ARI outbox and reconciles open connection requests — see lib/channel-manager/channex-sync.ts' },
  'channel-manager/channex/properties': { read: ['operator'], write: ['operator'], note: 'connect/disconnect a VIORA property to Channex (creates Channex property, runs full sync)' },
  'channel-manager/channex/adapters': { read: ['operator'], write: [], note: 'Channex platform catalogue + the per-platform field schema the request form renders' },
  'channel-manager/channex/connection-requests': { read: ['operator'], write: ['operator'], note: 'operator asks for a property↔OTA connection («طلب المزامنة»); only an admin can fulfil it — the [id] PATCH re-checks role per action' },
  'channel-manager/channex/connection-requests/[id]': { read: ['operator'], write: ['operator'], note: 'operator may only cancel their own; every admin action (set_link/mark_connected/check/reject) is re-checked inside the route' },

  // ---------- owners & finance (admin + owner) ----------
  'owners': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'owner-accounts': { read: ['owner'], write: ADMIN_ONLY, note: 'owners read their own statement; only admin settles' },
  'owner-accounts/[id]': { read: ['owner'], write: ADMIN_ONLY, note: 'marking a payout paid is an admin action' },
  'commission-rules': { read: ['owner'], write: ADMIN_ONLY, note: 'commission rates decide revenue split' },
  'commission-rules/[id]': { read: ['owner'], write: ADMIN_ONLY },
  'transactions': { read: ['operator', 'owner'], write: ['operator'], note: '/financial is admin+owner; operators post operational expenses' },
  'transactions/[id]': { read: ['operator', 'owner'], write: ADMIN_ONLY, note: 'deleting a ledger row is an admin action' },
  'finance/ledger': { read: ['owner'], write: ADMIN_ONLY },
  'finance/adjustments': { read: ['owner'], write: ADMIN_ONLY, note: 'manual ledger corrections' },
  'finance/party-accounts': { read: ['owner'], write: [], note: 'الحسابات الجارية — running balance per party; an owner only ever gets their own row' },
  'finance/party-accounts/[id]': { read: ['owner'], write: [], note: 'per-party drill-down ledger' },
  'transfers': {
    read: ['owner', 'operator'],
    write: ['operator'],
    note: 'moves money; an operator records its own company\'s owner settlements (see CompanyOwnersSection\'s "تسوية" action) and reads back its own company\'s transfer history — the GET handler pins an operator to companyId and an owner to ownerId (never client-supplied) — row/company-scoped server-side in recordOwnerSettlement/recordInternalTransfer',
  },
  // ---------- companies / onboarding (admin + owner) ----------
  'companies': { read: ADMIN_ONLY, write: ADMIN_ONLY, publicWrite: true, note: 'POST is public self-registration (a prospect signs its own company up — type `owner` refused there: owner accounts are operator-created only); the handler owns all input validation. GET listing is the admin onboarding panel and is UNSCOPED (contactEmail/crNumber/vatNumber/adminNote), so it must never widen — owners lost it 2026-08-20 with the /clients page; their picker is companies/operators.' },
  'companies/me': { read: ALL, write: [], note: 'every role reads its own company\'s trial/suspension state (minimal shape) to decide what the dashboard shell renders' },
  'companies/[id]': { read: ['owner', 'operator'], write: ADMIN_ONLY, note: 'an operator may read its own company' },
  'companies/[id]/subscribe': { read: [], write: [], machine: 'public', action: true, note: 'POST-only; public self-serve — creates a one-off Tap charge (no card saved) to open or renew the company\'s subscription, via an optional planId in the body. No session required (also used right after anonymous registration).' },
  'companies/[id]/staff': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'admin staff tab on /clients; the handler has always required isAdmin — the registry used to say operator/owner and silently disagree. Note `owner` is NOT an assignable staff role here (rolesForCompanyType): owner accounts are operator-created via POST /api/users only.' },
  'companies/[id]/staff/[userId]': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'companies/[id]/properties': { read: ['owner', 'operator'], write: ADMIN_ONLY },
  'companies/[id]/units': { read: ['owner', 'operator'], write: ADMIN_ONLY },
  'companies/[id]/report': { read: ['owner', 'operator'], write: [] },
  'companies/[id]/owners': { read: ['owner', 'operator'], write: [], note: 'الملاك الشركاء — owner cards + live payment figures scoped to this company; handler allows admin (any company) or an operator reading its OWN company (its dashboard section)' },
  'companies/[id]/owners/[ownerId]': { read: ['owner', 'operator'], write: [], note: 'read-only detail view for one partnered owner (properties/units, contracts, applicable commission rule) backing the card\'s detail modal; same allowed() check as the collection route above, PLUS an independent check that ownerId actually belongs to this company (rejects with 403, does not just filter silently) since — unlike the collection route — ownerId is client-supplied' },
  'companies/operators': { read: ['owner', 'operator'], write: [], note: 'minimal active-operator-company picker for an owner adding their own property' },
  'companies/directory': { read: ['operator'], write: ADMIN_ONLY, note: 'operator browse list of active cleaning/maintenance companies for the CompanyPartnership request flow — distinct from `companies` (admin onboarding panel, no operator read access there)' },
  'companies/executor': {
    read: [], write: ['operator'], action: true,
    note: 'POST-only: an operating company FOUNDS a cleaning/maintenance company — Company + supervisor account + an auto-approved CompanyPartnership (autoCreated flag) in one transaction, subject to PARTNERSHIP_CAP. The one deliberate exception to the request/approve handshake, because the operator is provisioning its own partner.',
  },
  'companies/service-areas': {
    read: ['cleaning_supervisor', 'maintenance_supervisor'],
    write: ['cleaning_supervisor', 'maintenance_supervisor'],
    note: 'self-service: a cleaning/maintenance company\'s own supervisor manages the cities/neighborhoods it serves (/service-areas page), read by companies/directory for the operator-facing filter. Row-scoped to scope.companyId, never a client-supplied id.',
  },
  'companies/trial-extension': { read: [], write: COMPANY_MANAGERS, action: true, note: 'POST-only; a suspended (trial_expired) company manager requests a 30-day extension. Row-scoped to the caller\'s own companyId — admin review happens on the onboarding page / trial-extension-requests API.' },
  'trial-extension-requests': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'admin review queue for trial-extension requests (onboarding page)' },
  'trial-extension-requests/[id]': { read: ADMIN_ONLY, write: ADMIN_ONLY },
  'contact-requests': { read: ADMIN_ONLY, write: ADMIN_ONLY, publicWrite: true, note: 'POST is the public /request-contact lead form; GET listing (admin "طلبات التواصل" page) stays admin-only.' },
  'contact-requests/[id]': { read: ADMIN_ONLY, write: ADMIN_ONLY, note: 'PATCH marks a lead contacted (archived, never deleted)' },
  'site-visits': { read: [], write: [], publicWrite: true, action: true, note: 'POST-only anonymous visit ping from the public marketing site (SiteVisitTracker) — upserts a SiteVisitor row per browser. No GET: the admin dashboard reads the counts through /api/dashboard.' },
  'onboarding': { read: ADMIN_ONLY, write: ADMIN_ONLY },

  // ---------- core operations (admin + operator + owner) ----------
  'dashboard': { read: ['operator', 'owner'], write: [] },
  // Intentionally looser than the /bookings PAGE (operator-only since
  // 2026-08-20): the owner's /reports statement is folded CLIENT-side by
  // buildOwnerStatement(), which needs the owner's own booking rows for
  // revenue/nights. bookingWhere() already narrows an owner to bookings on
  // properties they own, so this grants their own numbers — not the operator's
  // reservation desk. Page access removed ≠ API read removed.
  'bookings': { read: ['operator', 'owner'], write: ['operator'], note: 'owners read (their own rows, for the /reports statement); operators run the calendar' },
  'bookings/[id]': { read: ['operator', 'owner'], write: ['operator'], note: 'was fully open — anyone could edit or delete any booking' },
  // Crew read properties for the building name beside the unit number;
  // propertyWhere() narrows an executor to the properties their own tasks
  // reference, never the operator's whole portfolio.
  // 2026-08-20 — owner WRITE retired («تبسيط كامل»): registering a property or
  // moving it to another operating company is operator/admin work now. The
  // owner-self-service branches inside properties/route.ts (ownerSelfRegistered)
  // and properties/[id]/route.ts (ownerCompanyUpdate) are left in place but are
  // unreachable — the proxy rejects an owner write before the handler runs.
  // Owner READ stays: the /reports owner statement folds properties client-side
  // (buildOwnerStatement in lib/finance/owner-payout.ts), and propertyWhere()
  // already narrows an owner to their own rows.
  'properties': { read: OPS_READ_UNITS, write: ['operator'] },
  'properties/[id]': { read: OPS_READ_UNITS, write: ['operator'] },
  'properties/[id]/documents': { read: ['operator', 'owner'], write: ['operator'] },
  'properties/[id]/documents/[docId]': { read: ['operator', 'owner'], write: ['operator'] },
  // The operator<->executor-company handshake (see CompanyPartnership in the
  // schema) required before a cleaning/maintenance Task can be created for
  // that executor — inbox/outbox (GET), new request (POST, operator only),
  // approve/reject/withdraw/end (PATCH [id]). Explicit role list (rather than
  // reusing COMPANY_MANAGERS, which happens to match today) so this stays
  // correct even if COMPANY_MANAGERS' membership changes for unrelated
  // billing reasons — all row-scoped server-side against the caller's own scope.
  'company-partnerships': {
    read: ['operator', 'cleaning_supervisor', 'maintenance_supervisor'],
    write: ['operator', 'cleaning_supervisor', 'maintenance_supervisor'],
  },
  'company-partnerships/[id]': {
    read: ['operator', 'cleaning_supervisor', 'maintenance_supervisor'],
    write: ['operator', 'cleaning_supervisor', 'maintenance_supervisor'],
  },
  'company-partnerships/approved-executor-ids': { read: ['operator'], write: ADMIN_ONLY },
  // Crew read units so a task can name the apartment it is for; unitWhere()
  // narrows an executor to the units their OWN tasks reference, never the
  // operator's wider portfolio.
  // Owner WRITE retired 2026-08-20 alongside 'properties' above — the owner has
  // no /properties page left to manage units from. Read stays for /reports.
  'units': { read: OPS_READ_UNITS, write: ['operator'] },
  'units/[id]': { read: OPS_READ_UNITS, write: ['operator'] },
  'units/[id]/documents': { read: ['operator', 'owner'], write: ['operator'] },
  'units/[id]/documents/[docId]': { read: ['operator', 'owner'], write: ['operator'] },
  // Owners dropped 2026-08-20 with the /payments page — guest payment links are
  // the operating company's collection workflow. What the owner is owed reaches
  // them through /financial + /party-accounts (settled money), not raw links.
  'payments': { read: ['operator'], write: ['operator'] },
  'payments/[id]': { read: COMPANY_MANAGERS, write: ['operator'], note: 'includes cleaning_supervisor/maintenance_supervisor so a company can pull-refresh its own subscription payment (companies/[id]/subscribe callback); row-scoped by companyId' },
  'payments/[id]/simulate': { read: [], write: ['operator'], action: true, note: 'POST-only, test fixture: fabricates a payment. The payments UI offers it to operators whenever the provider is mock, so the registry has to match; the handler refuses in production and against any live provider, and row-scopes non-admins by companyId.' },
  'payments/status': { read: ['operator'], write: [] },
  'subscription': { read: COMPANY_MANAGERS, write: [], note: 'a company manager reads its own billing subscription (row-scoped by companyId)' },
  'subscription/cancel': { read: [], write: COMPANY_MANAGERS, action: true, note: 'POST-only; schedules cancel-at-period-end for the caller’s own company' },
  // Automation rules/logs are the OPERATING company's internal machinery
  // (and the tables are platform-global, with booking summaries in the
  // logs) — owners were dropped 2026-08-20: their workspace is reports +
  // financials + their own data only.
  'automations': { read: ['operator'], write: ['operator'] },
  'automations/[id]': { read: ['operator'], write: ['operator'] },
  'automations/logs': { read: ['operator'], write: [] },
  'automations/meta': { read: ['operator'], write: [] },
  'reports': { read: ['operator', 'owner'], write: [] },

  // ---------- field work (ops crew) ----------
  'tasks': { read: OPS, write: OPS, note: 'crew update their own tasks; row scoping narrows to assignee' },
  'tasks/[id]': {
    read: OPS, write: OPS,
    note: 'was fully open. DELETE should be narrowed to admin/operator once the handler separates PATCH from DELETE.',
  },
  'task-categories': { read: OPS, write: ['operator'] },
  'task-categories/[id]': { read: OPS, write: ADMIN_ONLY },
  'maintenance': { read: ['operator', 'maintenance_supervisor', 'maintenance_worker', 'cleaning_supervisor'], write: ['operator', 'maintenance_supervisor', 'maintenance_worker'] },
  // Mirrors the /calendar page roles: operations crew only. Owners lost it
  // 2026-08-20 with the rest of the operational modules.
  'calendar': { read: OPS, write: [] },

  // ---------- everyone with a session ----------
  'notifications': { read: ALL, write: ALL, note: 'row-scoped to the caller AND their tenant by notificationWhere()' },
  'notifications/[id]': { read: ALL, write: ALL, note: 'was open — anyone could mark or delete another user’s notification' },
  'support': { read: ALL, write: ALL },
  'support/[id]': { read: ALL, write: ALL },
  'push-tokens': { read: [], write: ALL, action: true, note: 'register/remove the caller’s own device token for push; no GET, scoped to the session by handler' },
  'messages': { read: ['operator'], write: ['operator'], note: 'guest messaging — the operating company talks to guests; owners dropped 2026-08-20 with the /bookings page that hosted the panel' },
  'messages/status': { read: ['operator'], write: [] },
  'whatsapp/send': { read: [], write: ['operator'], action: true, note: 'POST-only; sends on the company’s behalf' },
  'whatsapp/status': {
    read: ['operator'],
    write: ADMIN_ONLY,
    note: 'write (POST) is the admin-only "start WaslaTech device" pairing action; read is the operator dashboard panel + the admin settings section (owners dropped 2026-08-20 — no consumer left in their workspace)',
  },

  // ---------- marketplace ----------
  // Owners dropped 2026-08-20 with the /store page — procurement is the
  // operating company's job under the owner-simplification rule.
  // 2026-08-22: cleaning_supervisor/cleaning_worker granted read access —
  // the Store's cleaning-supplies category is now orderable by cleaning
  // companies, not just operators (see the 'orders' entries below).
  // 2026-08-24: the supplier role was removed — the catalogue is now
  // ADMIN-MANAGED («المتجر من مسؤوليات الادمين»). write is ADMIN_ONLY;
  // operators and cleaning crews browse and order, they never list.
  'products': { read: ['operator', 'cleaning_supervisor', 'cleaning_worker'], write: ADMIN_ONLY },
  'products/[id]': { read: ['operator', 'cleaning_supervisor', 'cleaning_worker'], write: ADMIN_ONLY },

  // Store order requests (no payment — an admin confirms/rejects/fulfills
  // and the requester is notified; see CompanyPartnership for the same
  // request/respond shape). `admin` always bypasses, so it is never listed.
  'orders': { read: ['operator', 'cleaning_supervisor', 'cleaning_worker'], write: ['operator', 'cleaning_supervisor', 'cleaning_worker'] },
  'orders/[id]': { read: ['operator', 'cleaning_supervisor', 'cleaning_worker'], write: ['operator', 'cleaning_supervisor', 'cleaning_worker'] },
};

/** Normalise a concrete request path to a key in the table. */
export function permissionKeyFor(pathname: string): string | null {
  const clean = pathname.replace(/^\/?api\//, '').replace(/\/+$/, '').split('?')[0];
  if (API_PERMISSIONS[clean]) return clean;

  // Try replacing concrete segments with [param], longest match first.
  const parts = clean.split('/');
  const candidates: string[] = [];
  const build = (i: number, acc: string[]) => {
    if (i === parts.length) { candidates.push(acc.join('/')); return; }
    build(i + 1, [...acc, parts[i]]);
    build(i + 1, [...acc, `[${parts[i]}]`]);
  };
  build(0, []);
  const named = Object.keys(API_PERMISSIONS);
  let best: string | null = null;
  for (const c of candidates) {
    const hit = named.find((k) => k === c || k.replace(/\[[^\]]+\]/g, '[p]') === c.replace(/\[[^\]]+\]/g, '[p]'));
    if (hit && (!best || hit.length > best.length)) best = hit;
  }
  return best;
}

/**
 * Is this method reachable anonymously (no session required at all)? Distinct
 * from `isAllowed`, which decides whether a *known* role passes — this decides
 * whether the proxy may skip resolving a session entirely. `machine` entries
 * authenticate inside their own handler, so they count as public here too.
 */
export function isPublicFor(perm: ApiPermission, method: string): boolean {
  if (perm.machine) return true;
  const isRead = method === 'GET' || method === 'HEAD';
  if (isRead) return perm.publicRead === true;
  return perm.publicWrite === true;
}

/**
 * Does `role` satisfy this entry for the given HTTP method?
 *
 * `ctx` carries the resolved API key and the caller's admin-team role for the
 * case where the role is 'admin':
 *   - adminRole = null/undefined → root admin / CEO, always passes.
 *   - adminRole set              → team member, delegated to adminRoleCanApi()
 *     (the view/create/edit/delete matrix in lib/admin-roles.ts).
 */
export function isAllowed(
  perm: ApiPermission,
  role: UserRole | null,
  method: string,
  ctx?: { key?: string; adminRole?: AdminRole | null },
): boolean {
  if (perm.machine) return true; // handled by its own signature/secret check
  if (role === null) return false; // fail closed
  if (role === 'admin') {
    // Root admin / CEO — no restriction.
    if (!ctx?.adminRole) return true;
    // Admin-team member — delegated to the role matrix.
    return adminRoleCanApi(ctx.adminRole, ctx.key ?? '', method);
  }
  const list = method === 'GET' || method === 'HEAD' ? perm.read : perm.write;
  return list.includes(role);
}
