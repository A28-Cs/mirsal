// VIORA — typed client-side API wrapper
//
// Thin fetch helpers used by the store's write-through actions and the initial
// hydration. Every endpoint returns the `{ ok, data }` envelope from
// api-helpers; these helpers unwrap it and throw on failure so callers can
// use try/catch.

import type {
  User,
  Property,
  Unit,
  Booking,
  Task,
  TaskAuditEntry,
  TaskCategory,
  Transaction,
  DashboardStats,
  PlatformStats,
  AdminAccountRevenue,
  SmartLock,
  AccessCode,
  AccessLog,
  Notification,
  Payment,
  Subscription,
  Company,
  SupportTicket,
  SupportCategory,
  SupportPriority,
  PropertyDocument,
  UnitDocument,
  CommissionRule,
  OwnerAccount,
  Product,
  Plan,
  TrialExtensionRequest,
  ContactRequest,
  CompanyPartnership,
  CompanyPartnershipStatus,
  CompanyType,
  CompanyServiceArea,
  Order,
  OrderStatus,
} from '@/types';

/** Minimal self-scoped company shape returned by GET /api/companies/me. */
export interface MyCompany {
  id: string;
  name: string;
  type: Company['type'];
  status: Company['status'];
  trialEndsAt: string | null;
  suspensionReason: Company['suspensionReason'] | null;
}

// ---- Channel Manager response shapes (kept here to avoid a global type churn) ----
export interface CMChannelStatus {
  platform: string;
  connected: boolean;
}
export interface CMStatus {
  provider: string;
  live: boolean;
  channels: CMChannelStatus[];
}
export interface CMListing {
  id: string;
  platform: string;
  status: 'draft' | 'pending' | 'published' | 'paused' | 'error';
  externalId: string | null;
  externalUrl: string | null;
  rate: number | null;
  provider: string;
  lastPushedAt: string | null;
  lastPushStatus: 'success' | 'error' | 'never';
  lastPushMessage: string | null;
}
export interface CMPublishResult {
  unitId: string;
  provider: string;
  live: boolean;
  results: {
    platform: string;
    status: string;
    externalId?: string | null;
    externalUrl?: string | null;
    error?: string;
  }[];
}

// Hard ceiling for any single request. Without this, a server handler that
// hangs (e.g. blocked on an unreachable DB connection on a deployed domain)
// would leave the fetch pending forever — and because the initial hydration
// awaits Promise.all() of ~17 requests, one stuck request would freeze the
// whole app on the "جاري التحميل..." loading screen indefinitely. With a
// timeout the request rejects, the store's per-endpoint `settle()` catches it
// and falls back to a safe default, so the UI always finishes loading.
const REQUEST_TIMEOUT_MS = 15_000;

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  // Abort the request if it exceeds REQUEST_TIMEOUT_MS. We merge with any
  // caller-supplied signal so external cancellation still works.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      // Always send the session cookie so the server can resolve the tenant
      // scope (data isolation). Disable caching so reads always reflect the
      // latest DB state right after a write (e.g. a freshly created booking).
      credentials: 'same-origin',
      cache: 'no-store',
      signal: init?.signal ?? controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch (err) {
    // Normalise an abort (timeout) into a clear, catchable error.
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`request_timeout: ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON response */
  }
  const env = json as { ok?: boolean; data?: T; error?: string } | null;
  if (!res.ok || !env?.ok) {
    // Attach the full envelope (minus ok/data) so callers that need structured
    // detail — e.g. the booking-deletion guard's { paidPayments, transactions }
    // counts — can read it via `(err as ApiError).details` instead of parsing
    // the message string.
    const { ok: _ok, data: _data, error, ...details } = env ?? {};
    const apiErr = new Error(error || `request_failed_${res.status}`) as ApiError;
    apiErr.status = res.status;
    if (Object.keys(details).length) apiErr.details = details;
    throw apiErr;
  }
  return env.data as T;
}

/** An Error thrown by `req()`, optionally carrying the API's structured error detail. */
export interface ApiError extends Error {
  status?: number;
  details?: Record<string, unknown>;
}

/** One category of records blocking a user delete, with how many there are. */
export interface UserDeleteBlocker {
  label: string;
  count: number;
}

/**
 * Break down the `{ blockers }` detail of a `user_has_dependent_records` 409
 * (see DELETE /api/users/[id]) so the confirmation can show the admin exactly
 * what a forced delete is about to destroy. Deleting the user cascades through
 * all of it (properties they own or operate and everything under them, tasks,
 * tickets and replies they authored); financial records — payments,
 * transactions, the owner ledger — are never touched.
 *
 * Returns null for any other error: the caller must then report a generic
 * failure and NOT offer to force-delete.
 */
export function describeUserDeleteBlockers(err: unknown): UserDeleteBlocker[] | null {
  const apiErr = err as ApiError;
  if (apiErr?.message !== 'user_has_dependent_records') return null;
  const blockers = (apiErr.details?.blockers ?? {}) as Record<string, number>;
  const labels: Record<string, string> = {
    ownedProperties: 'عقارات يملكها',
    operatedProperties: 'عقارات يديرها',
    createdTasks: 'مهام أنشأها',
    supportTickets: 'تذاكر دعم فني',
    supportReplies: 'ردود على تذاكر الدعم',
    trialExtensionRequests: 'طلبات تمديد التجربة',
    taskAuditEntries: 'إجراءات مسجّلة على المهام',
  };
  return Object.entries(blockers)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ({ label: labels[key] ?? key, count }));
}

// ---- Reads (initial hydration) ----
export const api = {
  // Collections
  // `scope: 'engaged'` narrows an operator's cleaning/maintenance rows to
  // partners it has actually dealt with — used by the Users
  // management page only. Omit it (as hydrate() does) to get the full
  // platform-wide pool the task-assignee picker and finance modals rely on.
  getUsers: (opts?: { scope?: 'engaged' }) =>
    req<User[]>('/api/users' + (opts?.scope ? `?scope=${opts.scope}` : '')),
  getProperties: () => req<Property[]>('/api/properties'),
  getUnits: () => req<Unit[]>('/api/units'),
  getBookings: () => req<Booking[]>('/api/bookings'),
  getTasks: () => req<Task[]>('/api/tasks'),
  // Custom task categories (admin-defined; built-ins are app-provided).
  getTaskCategories: () => req<TaskCategory[]>('/api/task-categories'),
  createTaskCategory: (c: Partial<TaskCategory>) =>
    req<TaskCategory>('/api/task-categories', { method: 'POST', body: JSON.stringify(c) }),
  deleteTaskCategory: (id: string) =>
    req<{ id: string }>(`/api/task-categories/${id}`, { method: 'DELETE' }),
  getTransactions: () => req<Transaction[]>('/api/transactions'),
  // ---- Owner finance: commission rules + payout ledger ----
  getCommissionRules: () => req<CommissionRule[]>('/api/commission-rules'),
  createCommissionRule: (r: Partial<CommissionRule>) =>
    req<CommissionRule>('/api/commission-rules', { method: 'POST', body: JSON.stringify(r) }),
  updateCommissionRule: (id: string, r: Partial<CommissionRule>) =>
    req<CommissionRule>(`/api/commission-rules/${id}`, { method: 'PATCH', body: JSON.stringify(r) }),
  deleteCommissionRule: (id: string) =>
    req<{ id: string }>(`/api/commission-rules/${id}`, { method: 'DELETE' }),
  getOwnerAccounts: () => req<OwnerAccount[]>('/api/owner-accounts'),
  recomputeOwnerAccounts: () =>
    req<OwnerAccount[]>('/api/owner-accounts?action=recompute', { method: 'POST' }),
  setOwnerAccountPaid: (id: string, paidOut: boolean) =>
    req<OwnerAccount>(`/api/owner-accounts/${id}`, { method: 'PATCH', body: JSON.stringify({ paidOut }) }),
  getDashboard: () => req<DashboardStats>('/api/dashboard'),
  // Platform-level KPIs for the admin (system manager) dashboard.
  getAdminOverview: () => req<PlatformStats>('/api/admin/overview'),
  getAdminOverviewAccounts: () => req<AdminAccountRevenue[]>('/api/admin/overview/accounts'),
  getCompanies: () => req<Company[]>('/api/companies'),
  getMyCompany: () => req<MyCompany | null>('/api/companies/me'),
  getPlans: () => req<Plan[]>('/api/plans'),
  requestTrialExtension: () =>
    req<TrialExtensionRequest>('/api/companies/trial-extension', { method: 'POST' }),
  getTrialExtensionRequests: () => req<TrialExtensionRequest[]>('/api/trial-extension-requests'),
  reviewTrialExtensionRequest: (id: string, action: 'approve' | 'reject', adminNote?: string) =>
    req<TrialExtensionRequest>(`/api/trial-extension-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action, adminNote }),
    }),
  getContactRequests: () => req<ContactRequest[]>('/api/contact-requests'),
  markContactRequestContacted: (id: string) =>
    req<ContactRequest>(`/api/contact-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'contacted' }),
    }),
  getLocks: () => req<SmartLock[]>('/api/locks'),
  getAccessCodes: () => req<AccessCode[]>('/api/access-codes'),
  getAccessLogs: () => req<AccessLog[]>('/api/access-logs'),

  // ---- Channel Manager (listing distribution to OTAs) ----
  getChannelManagerStatus: () =>
    req<CMStatus>('/api/channel-manager/status'),
  getChannelManagerListings: (unitId: string) =>
    req<CMListing[]>(`/api/channel-manager/listings?unitId=${encodeURIComponent(unitId)}`),
  publishToChannels: (unitId: string, platforms: string[]) =>
    req<CMPublishResult>('/api/channel-manager/publish', {
      method: 'POST',
      body: JSON.stringify({ unitId, platforms }),
    }),

  // Users
  createUser: (u: Partial<User>) => req<User>('/api/users', { method: 'POST', body: JSON.stringify(u) }),
  updateUser: (id: string, u: Partial<User>) => req<User>(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(u) }),
  deleteUser: (id: string, opts?: { force?: boolean }) =>
    req<{ id: string }>(`/api/users/${id}${opts?.force ? '?force=true' : ''}`, { method: 'DELETE' }),

  // Properties
  createProperty: (p: Partial<Property>) => req<Property>('/api/properties', { method: 'POST', body: JSON.stringify(p) }),
  updateProperty: (id: string, p: Partial<Property>) => req<Property>(`/api/properties/${id}`, { method: 'PATCH', body: JSON.stringify(p) }),
  deleteProperty: (id: string) => req<{ id: string }>(`/api/properties/${id}`, { method: 'DELETE' }),

  // Company partnerships (operator<->executor handshake, required before a
  // cleaning/maintenance task can be created for that executor) — box
  // defaults to 'incoming' server-side when omitted.
  getCompanyPartnerships: (opts?: { box?: 'incoming' | 'outgoing'; status?: CompanyPartnershipStatus }) => {
    const params = new URLSearchParams();
    if (opts?.box) params.set('box', opts.box);
    if (opts?.status) params.set('status', opts.status);
    const qs = params.toString();
    return req<CompanyPartnership[]>(`/api/company-partnerships${qs ? `?${qs}` : ''}`);
  },
  createCompanyPartnership: (executorCompanyId: string) =>
    req<CompanyPartnership>('/api/company-partnerships', {
      method: 'POST',
      body: JSON.stringify({ executorCompanyId }),
    }),
  respondToCompanyPartnership: (
    id: string,
    action: 'approve' | 'reject' | 'withdraw' | 'end',
    note?: string,
  ) =>
    req<CompanyPartnership>(`/api/company-partnerships/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action, note }),
    }),
  /** Operator browse list of active cleaning/maintenance companies to request a partnership with. */
  getCompanyDirectory: (
    type: Extract<CompanyType, 'cleaning' | 'maintenance'>,
    opts?: { city?: string; neighborhood?: string },
  ) => {
    const params = new URLSearchParams({ type });
    if (opts?.city) params.set('city', opts.city);
    if (opts?.neighborhood) params.set('neighborhood', opts.neighborhood);
    return req<Array<{
      id: string;
      name: string;
      contactName: string;
      contactPhone: string;
      contactEmail: string;
      serviceAreas: CompanyServiceArea[];
      partnershipStatus: 'none' | CompanyPartnershipStatus;
    }>>(`/api/companies/directory?${params.toString()}`);
  },
  /** Self-service: the caller's own cleaning/maintenance company's declared service areas. */
  getCompanyServiceAreas: () => req<CompanyServiceArea[]>('/api/companies/service-areas'),
  /** Replaces the caller's own company's service-area list wholesale. */
  updateCompanyServiceAreas: (areas: CompanyServiceArea[]) =>
    req<CompanyServiceArea[]>('/api/companies/service-areas', {
      method: 'PUT',
      body: JSON.stringify({ areas }),
    }),
  /** Executor Company.ids the caller's own operator company has an APPROVED partnership with, for the given type. */
  getApprovedExecutorCompanyIds: (type: Extract<CompanyType, 'cleaning' | 'maintenance'>) =>
    req<string[]>(`/api/company-partnerships/approved-executor-ids?type=${type}`),
  /**
   * An operator FOUNDS a cleaning/maintenance company: Company + supervisor
   * manager account + an auto-approved partnership, in one transaction
   * (POST /api/companies/executor). Subject to the same partnership cap.
   */
  createExecutorCompany: (body: {
    type: Extract<CompanyType, 'cleaning' | 'maintenance'>;
    name: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
  }) =>
    req<{ company: Company; supervisor: User; partnership: CompanyPartnership }>(
      '/api/companies/executor',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  // Units
  createUnit: (u: Partial<Unit>) => req<Unit>('/api/units', { method: 'POST', body: JSON.stringify(u) }),
  updateUnit: (id: string, u: Partial<Unit>) => req<Unit>(`/api/units/${id}`, { method: 'PATCH', body: JSON.stringify(u) }),
  deleteUnit: (id: string) => req<{ id: string }>(`/api/units/${id}`, { method: 'DELETE' }),

  // Bookings
  createBooking: (b: Partial<Booking>) => req<Booking>('/api/bookings', { method: 'POST', body: JSON.stringify(b) }),
  updateBooking: (id: string, b: Partial<Booking>) => req<Booking>(`/api/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteBooking: (id: string, opts?: { force?: boolean }) =>
    req<{ id: string }>(`/api/bookings/${id}${opts?.force ? '?force=true' : ''}`, { method: 'DELETE' }),

  // Tasks (PATCH accepts an optional `audit` entry appended atomically)
  createTask: (t: Partial<Task>) => req<Task>('/api/tasks', { method: 'POST', body: JSON.stringify(t) }),
  updateTask: (id: string, t: Partial<Task> & { audit?: TaskAuditEntry }) =>
    req<Task>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(t) }),
  deleteTask: (id: string) => req<{ id: string }>(`/api/tasks/${id}`, { method: 'DELETE' }),

  // Transactions
  createTransaction: (t: Partial<Transaction>) => req<Transaction>('/api/transactions', { method: 'POST', body: JSON.stringify(t) }),
  deleteTransaction: (id: string) => req<{ id: string }>(`/api/transactions/${id}`, { method: 'DELETE' }),

  // Smart locks
  getLockStatus: () => req<{ provider: string; live: boolean }>('/api/locks/status'),
  createLock: (l: Partial<SmartLock>) => req<SmartLock>('/api/locks', { method: 'POST', body: JSON.stringify(l) }),
  updateLock: (id: string, l: Partial<SmartLock>) => req<SmartLock>(`/api/locks/${id}`, { method: 'PATCH', body: JSON.stringify(l) }),
  deleteLock: (id: string) => req<{ deleted: boolean }>(`/api/locks/${id}`, { method: 'DELETE' }),
  refreshLock: (id: string) => req<SmartLock>(`/api/locks/${id}`),
  unlockLock: (id: string, actorName?: string) =>
    req<{ unlocked: boolean; log: AccessLog }>(`/api/locks/${id}/unlock`, { method: 'POST', body: JSON.stringify({ actorName }) }),
  getLockLogs: (id: string, limit?: number) =>
    req<AccessLog[]>(`/api/locks/${id}/logs${limit ? `?limit=${limit}` : ''}`),

  // Access codes
  createAccessCode: (c: Partial<AccessCode> & { start?: string; end?: string }) =>
    req<AccessCode>('/api/access-codes', { method: 'POST', body: JSON.stringify(c) }),
  revokeAccessCode: (id: string) => req<AccessCode>(`/api/access-codes/${id}`, { method: 'DELETE' }),

  // Notifications
  getNotifications: (userId?: string, limit?: number) => {
    const qs = new URLSearchParams();
    if (userId) qs.set('userId', userId);
    if (limit) qs.set('limit', String(limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<Notification[]>(`/api/notifications${suffix}`);
  },
  markNotificationRead: (id: string, isRead = true) =>
    req<Notification>(`/api/notifications/${id}`, { method: 'PATCH', body: JSON.stringify({ isRead }) }),
  markAllNotificationsRead: (userId?: string) =>
    req<{ updated: boolean }>('/api/notifications', { method: 'PATCH', body: JSON.stringify({ userId }) }),

  // Messaging
  getMessageStatus: () =>
    req<{ email: { provider: string; live: boolean }; sms: { provider: string; live: boolean }; live: boolean }>(
      '/api/messages/status',
    ),

  // Payments (Tap)
  getPayments: () => req<Payment[]>('/api/payments'),
  getPaymentStatus: () => req<{ provider: string; live: boolean }>('/api/payments/status'),
  createPayment: (input: {
    bookingId: string;
    /** Custom charge in halalas. Omit to collect the outstanding balance. */
    amount?: number;
    description?: string;
    send?: boolean;
    createdBy?: string;
    createdName?: string;
    expiresAt?: string;
  }) =>
    req<Payment & { sentChannels: string[] }>('/api/payments', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  refreshPayment: (id: string) => req<Payment>(`/api/payments/${id}`),
  simulatePayment: (id: string) =>
    req<Payment>(`/api/payments/${id}/simulate`, { method: 'POST' }),

  // Recurring subscription (the caller's own company)
  getSubscription: () => req<Subscription | null>('/api/subscription'),
  cancelSubscription: () =>
    req<Subscription>('/api/subscription/cancel', { method: 'POST' }),

  // Support tickets (per-user; admin = support team sees all)
  getSupportTickets: () => req<SupportTicket[]>('/api/support'),
  createSupportTicket: (input: {
    subject: string;
    message: string;
    category: SupportCategory;
    priority: SupportPriority;
  }) =>
    req<SupportTicket>('/api/support', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  replySupportTicket: (id: string, text: string) =>
    req<SupportTicket>(`/api/support/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'reply', text }),
    }),
  resolveSupportTicket: (id: string) =>
    req<SupportTicket>(`/api/support/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'resolve' }),
    }),

  // Property documents (linked directly to a property).
  getPropertyDocuments: (propertyId: string) =>
    req<PropertyDocument[]>(`/api/properties/${propertyId}/documents`),
  uploadPropertyDocument: (
    propertyId: string,
    input: {
      title: string;
      notes?: string;
      category?: string;
      fileData: string;
      fileName: string;
      fileSize: number;
      fileType?: string;
    },
  ) =>
    req<PropertyDocument>(`/api/properties/${propertyId}/documents`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deletePropertyDocument: (propertyId: string, docId: string) =>
    req<{ id: string }>(`/api/properties/${propertyId}/documents/${docId}`, {
      method: 'DELETE',
    }),

  // Unit documents (linked directly to a unit; mirrors property documents).
  getUnitDocuments: (unitId: string) =>
    req<UnitDocument[]>(`/api/units/${unitId}/documents`),
  uploadUnitDocument: (
    unitId: string,
    input: {
      title: string;
      notes?: string;
      category?: string;
      fileData: string;
      fileName: string;
      fileSize: number;
      fileType?: string;
    },
  ) =>
    req<UnitDocument>(`/api/units/${unitId}/documents`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteUnitDocument: (unitId: string, docId: string) =>
    req<{ id: string }>(`/api/units/${unitId}/documents/${docId}`, {
      method: 'DELETE',
    }),

  // Store products (المتجر) — the same catalogue the mobile app reads/writes.
  getProducts: () => req<Product[]>('/api/products'),
  createProduct: (p: {
    nameAr: string;
    category: string;
    price: number;
    unit?: string;
    description?: string;
    emoji?: string;
    image?: string;
  }) => req<Product>('/api/products', { method: 'POST', body: JSON.stringify(p) }),
  updateProduct: (id: string, p: Partial<Product>) =>
    req<Product>(`/api/products/${id}`, { method: 'PATCH', body: JSON.stringify(p) }),
  deleteProduct: (id: string) => req<{ id: string }>(`/api/products/${id}`, { method: 'DELETE' }),

  // Store order requests (no payment — an admin confirms/rejects/fulfills,
  // the requester is notified). See CompanyPartnership above for the same
  // request/respond shape.
  getOrders: (opts?: { status?: OrderStatus }) => {
    const params = new URLSearchParams();
    if (opts?.status) params.set('status', opts.status);
    const qs = params.toString();
    return req<Order[]>(`/api/orders${qs ? `?${qs}` : ''}`);
  },
  createOrder: (body: { items: { productId: string; quantity: number }[]; note?: string }) =>
    req<Order>('/api/orders', { method: 'POST', body: JSON.stringify(body) }),
  respondToOrder: (id: string, action: 'confirm' | 'reject' | 'fulfill' | 'cancel', note?: string) =>
    req<Order>(`/api/orders/${id}`, { method: 'PATCH', body: JSON.stringify({ action, note }) }),

  // ---- Session self-probe (RBAC Phase 2) ----
  // Re-fetches the caller's own adminRole + live moduleAccess snapshot — used
  // by hydrate() so a persisted (localStorage) session picks up a CEO's
  // matrix edits on the next full page load instead of staying pinned to
  // whatever was true at the original login.
  // NOT req(): the auth routes return `{ ok, user }` (a shape login/
  // impersonation consumers already depend on), while req() unwraps the
  // standard `{ ok, data }` envelope — going through req() here silently
  // yielded `undefined` and defeated the whole self-heal (caught live
  // 2026-08-24: a persisted admin-team session never picked up its
  // adminRole, so the sidebar stayed full-width client-side).
  getMe: async (): Promise<User | null> => {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; user?: User } | null;
    if (!res.ok || !json?.ok || !json.user) throw new Error('me_unavailable');
    return json.user;
  },

  // ---- Admin-team RBAC matrix editor (root admin / CEO only) ----
  getRolePermissions: () =>
    req<{ roles: string[]; modules: string[]; matrix: Record<string, Record<string, string[]>> }>(
      '/api/admin/role-permissions',
    ),
  updateRolePermission: (role: string, module: string, actions: string[]) =>
    req<{ role: string; module: string; actions: string[] }>(
      `/api/admin/role-permissions/${role}/${module}`,
      { method: 'PUT', body: JSON.stringify({ actions }) },
    ),
};
