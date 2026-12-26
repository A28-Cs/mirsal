import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { User, Booking, Task, TaskCategory, Property, Unit, Transaction, Notification, DashboardStats, ChannelLink, BookingSource, TaskAuditEntry, SmartLock, AccessCode, AccessLog, Payment, Subscription, CommissionRule, OwnerAccount } from '@/types';
import { checkBookingConflict, ConflictResult } from '@/lib/availability';
import { sourceForPlatform } from '@/lib/channels/reconcile';
import { api, type ApiError } from '@/lib/data/client';
import { emitTaskWriteFailure } from '@/lib/tasks/task-write-events';

// VIORA store — DB-backed with write-through.
//
// The arrays below act as an in-memory cache that is HYDRATED from the API on
// app load (see `hydrate()`), so the whole UI keeps reading from the store
// exactly as before. Every mutating action updates the cache optimistically
// AND persists the change to PostgreSQL via the /api routes. Only the auth
// user is persisted to localStorage; all domain data now lives in the database.

/** Empty stats placeholder until the dashboard endpoint hydrates real numbers. */
const emptyStats: DashboardStats = {
  totalProperties: 0,
  totalUnits: 0,
  occupancyRate: 0,
  activeBookings: 0,
  pendingTasks: 0,
  monthlyRevenue: 0,
  monthlyExpenses: 0,
  unitsByStatus: { available: 0, occupied: 0, reserved: 0, cleaning: 0, maintenance: 0 },
};

/** Log a write-through failure without crashing the optimistic UI. */
function reportError(action: string, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[store] ${action} failed to persist:`, msg);
}

/** The server error code carried by a thrown ApiError (or the raw message). */
function errCode(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Turn a thrown API error into a readable string for the small set of flows
 * that show the caller their SPECIFIC failure reason instead of a blind "try
 * again" (payment-link creation, where the cause can be a gateway credential
 * problem, a merchant-account restriction, or bad guest data — all different
 * fixes). Falls back to the bare message when there's no structured detail.
 */
function describeApiError(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const apiErr = err as ApiError;
    const detail = apiErr.details?.detail;
    if (typeof detail === 'string' && detail) return `${apiErr.message}: ${detail}`;
    return apiErr.message || 'unknown_error';
  }
  return String(err);
}

interface AppState {
  // Auth
  currentUser: User | null;
  setCurrentUser: (user: User | null) => void;
  logout: () => void;
  /** The REAL account stashed while impersonating another user — an admin via
   * «دخول» on /users, or an operating company via «دخول كحساب المالك» on
   * /company-owners (2026-08-20). Named for its original admin-only use; it is
   * persisted, so renaming it would need a store-version migration for no
   * behavioural gain. */
  impersonatorAdmin: User | null;
  /** Impersonate `user`: mints a server-side impersonation cookie (so every
   * read/write actually resolves as `user`, not the real caller — see
   * POST /api/auth/impersonate), stashes the current account so
   * `returnToAdmin` can restore it, and force-refreshes all cached data
   * under the new identity. Throws if the server rejects it (caller may not
   * impersonate this target, target inactive, etc). */
  loginAsUser: (user: User) => Promise<void>;
  /** Clear the impersonation cookie, restore the stashed real account (admin
   * or operator), and force-refresh all cached data back under it. */
  returnToAdmin: () => Promise<void>;

  // Hydration
  hydrated: boolean;
  hydrating: boolean;
  /** Load all domain data from the API into the in-memory cache. */
  hydrate: (force?: boolean) => Promise<void>;
  /** Refresh only the dashboard stats (computed server-side). */
  refreshDashboard: () => Promise<void>;

  // Data
  users: User[];
  properties: Property[];
  units: Unit[];
  bookings: Booking[];
  tasks: Task[];
  /** Admin-defined CUSTOM task categories (built-ins are app-provided). */
  taskCategories: TaskCategory[];
  transactions: Transaction[];
  /** Admin-defined commission rules driving the automated commission engine. */
  commissionRules: CommissionRule[];
  /** Per-booking owner ledger (payout accounting) — one row per payout booking. */
  ownerAccounts: OwnerAccount[];
  notifications: Notification[];
  dashboardStats: DashboardStats;

  // Smart locks
  smartLocks: SmartLock[];
  accessCodes: AccessCode[];
  accessLogs: AccessLog[];
  /** True when the active lock provider talks to real hardware (not the mock). */
  lockProviderLive: boolean;

  // Payments
  payments: Payment[];
  /** True when the active payment provider is real (Tap), not the mock. */
  paymentProviderLive: boolean;

  // Recurring subscription (the caller's own company; null if none/not a tenant)
  subscription: Subscription | null;
  fetchSubscription: () => Promise<Subscription | null>;
  cancelSubscription: () => Promise<Subscription | null>;

  // Booking actions
  addBooking: (booking: Booking) => void;
  /**
   * Safe add: rejects the booking if its dates conflict with an existing
   * blocking booking on the same unit. Returns the conflict result so the
   * caller can show a message. Only adds when hasConflict === false.
   */
  addBookingSafe: (booking: Booking) => ConflictResult;
  /**
   * Returns the saved booking (once the server responds) so a caller that
   * changed totalAmount can react to `saved.paymentWarning` — set only when
   * the new total dropped below what was already paid — with a one-time
   * toast. The optimistic local merge happens synchronously as before.
   */
  updateBooking: (id: string, data: Partial<Booking>) => Promise<Booking | void>;
  /**
   * Returns the delete promise so callers can react to a 409
   * (booking_has_financial_records — see DELETE /api/bookings/[id]) with a
   * specific confirmation instead of a generic error toast. Pass
   * `{ force: true }` to bypass the guard once the operator has confirmed.
   */
  deleteBooking: (id: string, opts?: { force?: boolean }) => Promise<void>;
  /** Check a prospective booking's dates against the current store state. */
  checkConflict: (unitId: string, checkIn: string, checkOut: string, ignoreBookingId?: string) => ConflictResult;

  // Task actions
  /** Resolves to the saved task, or null if the write failed (the optimistic
   *  row is rolled back and a task-write-events failure is emitted — see
   *  src/lib/tasks/task-write-events.ts). Existing callers that don't await
   *  this (fire-and-forget) are unaffected. */
  addTask: (task: Task) => Promise<Task | null>;
  updateTask: (id: string, data: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  /**
   * Apply a lifecycle update to a task AND append an audit-trail entry in the
   * same atomic state change, so the history can never drift from the data.
   */
  updateTaskWithAudit: (id: string, data: Partial<Task>, entry: TaskAuditEntry) => void;

  // Custom task category actions (write-through to /api/task-categories).
  addTaskCategory: (input: { labelAr: string; color: string; key?: string }) => Promise<TaskCategory | null>;
  deleteTaskCategory: (id: string) => Promise<void>;

  // Owner-finance actions (write-through to /api/commission-rules & /api/owner-accounts).
  addCommissionRule: (input: Partial<CommissionRule>) => Promise<CommissionRule | null>;
  updateCommissionRule: (id: string, input: Partial<CommissionRule>) => Promise<void>;
  deleteCommissionRule: (id: string) => Promise<void>;
  /** Rebuild the owner-account ledger server-side from bookings + rules. */
  recomputeOwnerAccounts: () => Promise<void>;
  /** Mark a ledger row as paid-out / unpaid (settlement toggle). */
  setOwnerAccountPaid: (id: string, paidOut: boolean) => Promise<void>;

  // Property & unit actions
  addProperty: (property: Property) => void;
  updateProperty: (id: string, data: Partial<Property>) => void;
  deleteProperty: (id: string) => void;
  addUnit: (unit: Unit) => void;
  updateUnit: (id: string, data: Partial<Unit>) => void;
  updateUnitStatus: (id: string, status: Unit['status']) => void;
  deleteUnit: (id: string) => void;

  // Channel-sync (iCal) actions
  addChannelLink: (unitId: string, link: ChannelLink) => void;
  updateChannelLink: (unitId: string, linkId: string, data: Partial<ChannelLink>) => void;
  removeChannelLink: (unitId: string, linkId: string) => void;
  /**
   * Merge externally-imported busy events (from a channel's iCal feed) into
   * bookings, skipping any that conflict with existing blocking bookings.
   * Returns how many were imported vs skipped.
   */
  importChannelEvents: (
    unitId: string,
    platform: string,
    events: { uid: string; start: string; end: string; summary: string }[],
  ) => { imported: number; skipped: number };

  // User actions
  // Both return the write-through promise (rejecting on e.g. a 409
  // email_exists) so a caller like AddUserModal/OwnerModal can await it and
  // show the specific failure inline instead of the modal silently closing.
  addUser: (user: User) => Promise<void>;
  updateUser: (id: string, data: Partial<User>) => Promise<void>;
  /**
   * Returns the delete promise so callers can react to a 409
   * (user_has_dependent_records — see DELETE /api/users/[id]) with a specific
   * confirmation instead of a generic error toast. Pass `{ force: true }` to
   * proceed once the admin has seen the counts and confirmed the cascade
   * (deletes every property this user owns/operates and everything under
   * them, plus tasks/tickets they authored — financial records are
   * unaffected, see the route).
   */
  deleteUser: (id: string, opts?: { force?: boolean }) => Promise<void>;
  toggleUserActive: (id: string) => void;

  // Transaction actions
  addTransaction: (transaction: Transaction) => void;
  deleteTransaction: (id: string) => void;

  // Notification actions
  addNotification: (notification: Notification) => void;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;

  // Payment actions
  /**
   * Create a Tap payment link for a booking and (by default) email it to
   * the guest. Returns the created payment (with the checkout
   * url) or null on failure — on failure, `lastPaymentError` is set to the
   * server's actual reason (e.g. a Tap gateway error code) so the caller can
   * show something more useful than a blind "try again", since this can fail
   * for very different, actionable reasons (gateway credentials, merchant
   * account not enabled for a payment method, invalid guest data, ...).
   */
  createPayment: (input: {
    bookingId: string;
    /** Custom charge in halalas. Omit to collect the outstanding balance. */
    amount?: number;
    description?: string;
    send?: boolean;
    expiresAt?: string;
  }) => Promise<Payment | null>;
  /** Set by `createPayment` on failure — the server/gateway's actual error detail. */
  lastPaymentError: string | null;
  /** Refresh a single payment's status from the provider. */
  refreshPayment: (id: string) => Promise<Payment | null>;
  /**
   * Re-fetch the whole payments list. Needed after a booking is created:
   * POST /api/bookings mints the direct booking's payment link server-side
   * (auto link, 2026-08-21), so the list the store loaded at startup doesn't
   * have it yet — without this the booking card would keep offering
   * "إنشاء رابط دفع" for a link that already exists.
   */
  refreshPayments: () => Promise<void>;
  /** DEV-only: simulate the guest paying (mock provider). */
  simulatePayment: (id: string) => Promise<Payment | null>;

  // Smart-lock actions (write-through)
  /** Add a new smart lock and assign it to a unit. Returns it (or null). */
  addSmartLock: (input: Partial<SmartLock>) => Promise<SmartLock | null>;
  /** Update lock metadata (e.g. rename). */
  updateSmartLock: (id: string, data: Partial<SmartLock>) => void;
  /**
   * Delete a lock entirely (frees its unit for a new lock — a unit can only
   * ever hold one). Returns true on success. Best-effort revokes any active
   * codes on the real device server-side first; that never blocks deletion.
   */
  deleteSmartLock: (id: string) => Promise<boolean>;
  /** Refresh a single lock's battery/status from the provider. */
  refreshSmartLock: (id: string) => Promise<void>;
  /** Remotely unlock a lock (simulated); records an access log. */
  unlockSmartLock: (id: string, actorName?: string) => Promise<boolean>;
  /**
   * Generate + provision a new access code on a lock. Returns the created code
   * (or null on failure). The provider mints the PIN server-side.
   */
  createAccessCode: (
    input: Partial<AccessCode> & { start?: string; end?: string },
  ) => Promise<AccessCode | null>;
  /** Revoke an access code (soft: keeps history). */
  revokeAccessCode: (id: string) => void;
  /**
   * Refetch locks + the access log from the server. Used to poll a light,
   * "near real-time" view of activity while the /locks page is open — there
   * is no push/websocket layer, so this is a plain refetch on a timer.
   */
  refreshLocksData: () => Promise<void>;

  // Utility
  resetData: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Auth
      currentUser: null,
      setCurrentUser: (user) => set({ currentUser: user }),
      logout: () => {
        set({ currentUser: null, impersonatorAdmin: null });
        // Best-effort: a stale impersonation cookie must not survive into
        // whoever logs into this browser next (shared machine, or the admin
        // logging back in themselves). Not awaited — logout must not block
        // on it, and the client already cleared its own state above.
        fetch('/api/auth/impersonate', { method: 'DELETE' }).catch(() => undefined);
      },
      impersonatorAdmin: null,
      loginAsUser: async (user) => {
        const res = await fetch('/api/auth/impersonate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.ok) {
          throw new Error(body?.error ?? 'impersonate_failed');
        }
        set((state) => ({
          impersonatorAdmin: state.impersonatorAdmin ?? state.currentUser,
          currentUser: body.user ?? user,
          // Show the loading screen (layout.tsx gates on `hydrated`) instead
          // of flashing the previous identity's cached data underneath the
          // new one until the forced re-hydrate below lands.
          hydrated: false,
        }));
        await get().hydrate(true);
      },
      returnToAdmin: async () => {
        await fetch('/api/auth/impersonate', { method: 'DELETE' }).catch(() => undefined);
        set((state) => ({
          currentUser: state.impersonatorAdmin,
          impersonatorAdmin: null,
          hydrated: false,
        }));
        await get().hydrate(true);
      },

      // Hydration
      hydrated: false,
      hydrating: false,
      hydrate: async (force = false) => {
        const state = get();
        if (state.hydrating) return;
        if (state.hydrated && !force) return;
        set({ hydrating: true });
        try {
          const userId = get().currentUser?.id;
          // Load every dataset independently. Some endpoints are role-gated
          // (e.g. /api/users is forbidden for non-managers like cleaning/
          // maintenance workers). Using Promise.allSettled — instead of
          // Promise.all — means a single forbidden/failed endpoint degrades
          // gracefully to a safe default rather than aborting the whole load
          // and leaving the user staring at an error with an empty dashboard.
          const settle = async <T>(label: string, p: Promise<T>, fallback: T): Promise<T> => {
            try {
              return await p;
            } catch (err) {
              // A `forbidden` here is the DESIGNED outcome, not a fault: this
              // list is deliberately wider than any single role may read, and
              // narrowed further each time a module leaves a role's workspace
              // (an owner now 403s on payments/locks/tasks/users, a worker on
              // most of it). Reporting those as errors buried the genuine
              // failures — a real outage, a bad payload — in a wall of red on
              // every non-admin session, so only unexpected causes are raised.
              if (errCode(err) !== 'forbidden') reportError(`hydrate:${label}`, err);
              return fallback;
            }
          };

          const [
            me,
            users, properties, units, bookings, tasks, taskCategories, transactions,
            commissionRules, ownerAccounts, dashboardStats,
            smartLocks, accessCodes, accessLogs, lockStatus, notifications,
            payments, paymentStatus,
          ] = await Promise.all([
            // Re-probe our own identity so a session restored from localStorage
            // (a full page reload, not a fresh login) picks up the CEO's latest
            // RBAC matrix edits (adminRole/moduleAccess, see lib/admin-roles.ts)
            // instead of staying pinned to whatever was true at original login.
            // Non-fatal: on failure the persisted user is left exactly as-is.
            settle('me', api.getMe(), null as Awaited<ReturnType<typeof api.getMe>> | null),
            settle('users', api.getUsers(), [] as Awaited<ReturnType<typeof api.getUsers>>),
            settle('properties', api.getProperties(), [] as Awaited<ReturnType<typeof api.getProperties>>),
            settle('units', api.getUnits(), [] as Awaited<ReturnType<typeof api.getUnits>>),
            settle('bookings', api.getBookings(), [] as Awaited<ReturnType<typeof api.getBookings>>),
            settle('tasks', api.getTasks(), [] as Awaited<ReturnType<typeof api.getTasks>>),
            settle('taskCategories', api.getTaskCategories(), [] as Awaited<ReturnType<typeof api.getTaskCategories>>),
            settle('transactions', api.getTransactions(), [] as Awaited<ReturnType<typeof api.getTransactions>>),
            settle('commissionRules', api.getCommissionRules(), [] as Awaited<ReturnType<typeof api.getCommissionRules>>),
            settle('ownerAccounts', api.getOwnerAccounts(), [] as Awaited<ReturnType<typeof api.getOwnerAccounts>>),
            settle('dashboard', api.getDashboard(), emptyStats),
            settle('locks', api.getLocks(), [] as Awaited<ReturnType<typeof api.getLocks>>),
            settle('accessCodes', api.getAccessCodes(), [] as Awaited<ReturnType<typeof api.getAccessCodes>>),
            settle('accessLogs', api.getAccessLogs(), [] as Awaited<ReturnType<typeof api.getAccessLogs>>),
            settle('lockStatus', api.getLockStatus(), { provider: 'mock', live: false } as Awaited<ReturnType<typeof api.getLockStatus>>),
            settle('notifications', api.getNotifications(userId, 50), [] as Awaited<ReturnType<typeof api.getNotifications>>),
            settle('payments', api.getPayments(), [] as Awaited<ReturnType<typeof api.getPayments>>),
            settle('paymentStatus', api.getPaymentStatus(), { provider: 'mock', live: false } as Awaited<ReturnType<typeof api.getPaymentStatus>>),
          ]);
          set((state) => ({
            users,
            properties,
            units,
            bookings,
            tasks,
            taskCategories,
            transactions,
            commissionRules,
            ownerAccounts,
            dashboardStats,
            smartLocks,
            accessCodes,
            accessLogs,
            lockProviderLive: lockStatus.live,
            notifications,
            payments,
            paymentProviderLive: paymentStatus.live,
            hydrated: true,
            // Merge the fresh adminRole/moduleAccess onto the CURRENT user
            // object rather than replacing it outright — `me` is a plain
            // re-probe of identity, not the richer object impersonation/login
            // flows may have already set (e.g. mid-request field updates).
            currentUser:
              me && state.currentUser
                ? { ...state.currentUser, adminRole: me.adminRole, moduleAccess: me.moduleAccess }
                : state.currentUser,
          }));
        } catch (err) {
          reportError('hydrate', err);
        } finally {
          set({ hydrating: false });
        }
      },
      refreshDashboard: async () => {
        try {
          const dashboardStats = await api.getDashboard();
          set({ dashboardStats });
        } catch (err) {
          reportError('refreshDashboard', err);
        }
      },

      // Data — start empty; hydrate() fills these from the database.
      users: [],
      properties: [],
      units: [],
      bookings: [],
      tasks: [],
      taskCategories: [],
      transactions: [],
      commissionRules: [],
      ownerAccounts: [],
      notifications: [],
      dashboardStats: emptyStats,
      smartLocks: [],
      accessCodes: [],
      accessLogs: [],
      lockProviderLive: false,
      payments: [],
      paymentProviderLive: false,
      lastPaymentError: null,
      subscription: null,

      // Booking actions (write-through)
      addBooking: (booking) => {
        set((state) => ({ bookings: [booking, ...state.bookings] }));
        api.createBooking(booking)
          .then((saved) => {
            set((s) => ({ bookings: s.bookings.map(b => b.id === booking.id ? saved : b) }));
            // The server may have auto-minted the booking's payment link.
            get().refreshPayments();
          })
          .catch((err) => reportError('addBooking', err));
      },
      checkConflict: (unitId, checkIn, checkOut, ignoreBookingId) =>
        checkBookingConflict(get().bookings, { unitId, checkIn, checkOut, ignoreBookingId }),
      addBookingSafe: (booking) => {
        const result = checkBookingConflict(get().bookings, {
          unitId: booking.unitId,
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
        });
        if (!result.hasConflict) {
          set((state) => ({ bookings: [booking, ...state.bookings] }));
          api.createBooking(booking)
            .then((saved) => {
              set((s) => ({ bookings: s.bookings.map(b => b.id === booking.id ? saved : b) }));
              // The server may have auto-minted the booking's payment link.
              get().refreshPayments();
            })
            .catch((err) => reportError('addBookingSafe', err));
        }
        return result;
      },
      updateBooking: (id, data) => {
        set((state) => ({ bookings: state.bookings.map(b => b.id === id ? { ...b, ...data } : b) }));
        return api.updateBooking(id, data)
          .then((saved) => {
            set((s) => ({ bookings: s.bookings.map(b => b.id === id ? saved : b) }));
            return saved;
          })
          .catch((err) => { reportError('updateBooking', err); });
      },
      deleteBooking: (id, opts) => {
        // Cache the removed row so a blocked/failed delete (e.g. the 409 from
        // the financial-records guard) can be rolled back into the list —
        // rejection is now an expected path, not just a rare network failure.
        const removed = get().bookings.find((b) => b.id === id);
        set((state) => ({ bookings: state.bookings.filter(b => b.id !== id) }));
        return api.deleteBooking(id, opts).then(
          () => undefined,
          (err) => {
            if (removed) {
              set((state) =>
                state.bookings.some((b) => b.id === id)
                  ? state
                  : { bookings: [...state.bookings, removed] },
              );
            }
            reportError('deleteBooking', err);
            throw err;
          },
        );
      },

      // Task actions (write-through). A failed write ROLLS BACK the optimistic
      // change and emits a task-write-events failure (see
      // src/lib/tasks/task-write-events.ts) so the tasks module's
      // TaskToastHost can surface it — e.g. the partnership gate's
      // `no_approved_partnership`, `worker_not_in_your_crew`, or the photo
      // close-guard's 422 previously only reached the console, leaving a
      // ghost row on screen that silently disagreed with the server.
      addTask: (task) => {
        set((state) => ({ tasks: [task, ...state.tasks] }));
        return api.createTask(task)
          .then((saved) => {
            set((s) => ({ tasks: s.tasks.map(t => t.id === task.id ? saved : t) }));
            return saved;
          })
          .catch((err) => {
            set((state) => ({ tasks: state.tasks.filter(t => t.id !== task.id) }));
            reportError('addTask', err);
            emitTaskWriteFailure({ action: 'addTask', taskId: task.id, code: errCode(err) });
            return null;
          });
      },
      updateTask: (id, data) => {
        const prev = get().tasks.find(t => t.id === id);
        set((state) => ({ tasks: state.tasks.map(t => t.id === id ? { ...t, ...data } : t) }));
        api.updateTask(id, data).catch((err) => {
          if (prev) set((state) => ({ tasks: state.tasks.map(t => t.id === id ? prev : t) }));
          reportError('updateTask', err);
          emitTaskWriteFailure({ action: 'updateTask', taskId: id, code: errCode(err) });
        });
      },
      updateTaskWithAudit: (id, data, entry) => {
        const prev = get().tasks.find(t => t.id === id);
        set((state) => ({
          tasks: state.tasks.map(t =>
            t.id === id ? { ...t, ...data, auditLog: [...(t.auditLog ?? []), entry] } : t
          ),
        }));
        // The API appends the audit entry atomically alongside the field update.
        api.updateTask(id, { ...data, audit: entry }).catch((err) => {
          if (prev) set((state) => ({ tasks: state.tasks.map(t => t.id === id ? prev : t) }));
          reportError('updateTaskWithAudit', err);
          emitTaskWriteFailure({ action: 'updateTaskWithAudit', taskId: id, code: errCode(err) });
        });
      },
      deleteTask: (id) => {
        const removed = get().tasks.find(t => t.id === id);
        set((state) => ({ tasks: state.tasks.filter(t => t.id !== id) }));
        api.deleteTask(id).catch((err) => {
          if (removed) {
            set((state) =>
              state.tasks.some((t) => t.id === id) ? state : { tasks: [...state.tasks, removed] },
            );
          }
          reportError('deleteTask', err);
          emitTaskWriteFailure({ action: 'deleteTask', taskId: id, code: errCode(err) });
        });
      },

      // Custom task category actions (write-through). Unlike the fire-and-forget
      // task writes these await the server so the caller learns the real id and
      // any validation error (duplicate/reserved key).
      addTaskCategory: async ({ labelAr, color, key }) => {
        try {
          const saved = await api.createTaskCategory({ labelAr, color, key });
          set((state) => ({ taskCategories: [...state.taskCategories, saved] }));
          return saved;
        } catch (err) {
          reportError('addTaskCategory', err);
          return null;
        }
      },
      deleteTaskCategory: async (id) => {
        set((state) => ({ taskCategories: state.taskCategories.filter((c) => c.id !== id) }));
        try {
          await api.deleteTaskCategory(id);
        } catch (err) {
          reportError('deleteTaskCategory', err);
        }
      },

      // Owner-finance actions (write-through). The commission engine + payout
      // ledger are computed server-side; these actions keep the cache in sync.
      addCommissionRule: async (input) => {
        try {
          const saved = await api.createCommissionRule(input);
          set((state) => ({ commissionRules: [saved, ...state.commissionRules] }));
          return saved;
        } catch (err) {
          reportError('addCommissionRule', err);
          return null;
        }
      },
      updateCommissionRule: async (id, input) => {
        try {
          const saved = await api.updateCommissionRule(id, input);
          set((state) => ({ commissionRules: state.commissionRules.map((r) => (r.id === id ? saved : r)) }));
        } catch (err) {
          reportError('updateCommissionRule', err);
        }
      },
      deleteCommissionRule: async (id) => {
        set((state) => ({ commissionRules: state.commissionRules.filter((r) => r.id !== id) }));
        try {
          await api.deleteCommissionRule(id);
        } catch (err) {
          reportError('deleteCommissionRule', err);
        }
      },
      recomputeOwnerAccounts: async () => {
        try {
          const rows = await api.recomputeOwnerAccounts();
          set({ ownerAccounts: rows });
        } catch (err) {
          reportError('recomputeOwnerAccounts', err);
        }
      },
      setOwnerAccountPaid: async (id, paidOut) => {
        set((state) => ({
          ownerAccounts: state.ownerAccounts.map((a) =>
            a.id === id ? { ...a, paidOut, paidAt: paidOut ? new Date().toISOString() : undefined } : a,
          ),
        }));
        try {
          const saved = await api.setOwnerAccountPaid(id, paidOut);
          set((state) => ({ ownerAccounts: state.ownerAccounts.map((a) => (a.id === id ? saved : a)) }));
        } catch (err) {
          reportError('setOwnerAccountPaid', err);
        }
      },

      // Property & unit actions (write-through)
      addProperty: (property) => {
        set((state) => ({ properties: [property, ...state.properties] }));
        api.createProperty(property)
          .then((saved) => set((s) => ({ properties: s.properties.map(p => p.id === property.id ? saved : p) })))
          .catch((err) => reportError('addProperty', err));
      },
      updateProperty: (id, data) => {
        set((state) => ({ properties: state.properties.map(p => p.id === id ? { ...p, ...data } : p) }));
        api.updateProperty(id, data).catch((err) => reportError('updateProperty', err));
      },
      deleteProperty: (id) => {
        set((state) => ({
          properties: state.properties.filter(p => p.id !== id),
          units: state.units.filter(u => u.propertyId !== id),
        }));
        api.deleteProperty(id).catch((err) => reportError('deleteProperty', err));
      },
      addUnit: (unit) => {
        set((state) => ({
          units: [...state.units, unit],
          properties: state.properties.map(p =>
            p.id === unit.propertyId ? { ...p, totalUnits: p.totalUnits + 1 } : p
          ),
        }));
        api.createUnit(unit)
          .then((saved) => set((s) => ({ units: s.units.map(u => u.id === unit.id ? saved : u) })))
          .catch((err) => reportError('addUnit', err));
      },
      updateUnit: (id, data) => {
        set((state) => ({ units: state.units.map(u => u.id === id ? { ...u, ...data } : u) }));
        api.updateUnit(id, data).catch((err) => reportError('updateUnit', err));
      },
      updateUnitStatus: (id, status) => {
        set((state) => ({ units: state.units.map(u => u.id === id ? { ...u, status } : u) }));
        api.updateUnit(id, { status }).catch((err) => reportError('updateUnitStatus', err));
      },
      deleteUnit: (id) => {
        set((state) => {
          const removed = state.units.find(u => u.id === id);
          return {
            units: state.units.filter(u => u.id !== id),
            properties: removed
              ? state.properties.map(p =>
                  p.id === removed.propertyId
                    ? { ...p, totalUnits: Math.max(0, p.totalUnits - 1) }
                    : p,
                )
              : state.properties,
          };
        });
        api.deleteUnit(id).catch((err) => reportError('deleteUnit', err));
      },

      // Channel-sync (iCal) actions — local cache only (sync handled by /api/channels).
      addChannelLink: (unitId, link) => set((state) => ({
        units: state.units.map(u =>
          u.id === unitId ? { ...u, channelLinks: [...(u.channelLinks ?? []), link] } : u
        ),
      })),
      updateChannelLink: (unitId, linkId, data) => set((state) => ({
        units: state.units.map(u =>
          u.id === unitId
            ? { ...u, channelLinks: (u.channelLinks ?? []).map(l => l.id === linkId ? { ...l, ...data } : l) }
            : u
        ),
      })),
      removeChannelLink: (unitId, linkId) => set((state) => ({
        units: state.units.map(u =>
          u.id === unitId
            ? { ...u, channelLinks: (u.channelLinks ?? []).filter(l => l.id !== linkId) }
            : u
        ),
      })),
      importChannelEvents: (unitId, platform, events) => {
        const state = get();
        const unit = state.units.find(u => u.id === unitId);
        const property = unit ? state.properties.find(p => p.id === unit.propertyId) : null;
        // Shared with the server so demo mode and DB mode agree on the source.
        const source: BookingSource = sourceForPlatform(platform);

        let imported = 0;
        let skipped = 0;
        const newBookings: Booking[] = [];
        const working = [...state.bookings];

        for (const ev of events) {
          const externalId = `ext-${platform}-${ev.uid}`;
          if (working.some(b => b.id === externalId)) { skipped++; continue; }
          const conflict = checkBookingConflict(working, {
            unitId,
            checkIn: ev.start,
            checkOut: ev.end,
          });
          if (conflict.hasConflict) { skipped++; continue; }

          const booking: Booking = {
            id: externalId,
            unitId,
            propertyId: property?.id || '',
            ownerId: property?.ownerId || '',
            operatorId: property?.operatorId || '',
            guestName: ev.summary || `حجز ${source}`,
            guestPhone: '',
            source,
            status: 'confirmed',
            checkIn: ev.start,
            checkOut: ev.end,
            totalAmount: 0,
            commission: 0,
            notes: `مستورد من ${platform} عبر iCal`,
            createdAt: new Date().toISOString().slice(0, 10),
          };
          working.push(booking);
          newBookings.push(booking);
          imported++;
        }

        if (newBookings.length > 0) {
          set((s) => ({ bookings: [...newBookings, ...s.bookings] }));
          // Persist each imported booking (ignore individual conflicts server-side).
          for (const b of newBookings) {
            api.createBooking(b).catch((err) => reportError('importChannelEvents', err));
          }
        }
        return { imported, skipped };
      },

      // User actions (write-through)
      addUser: (user) => {
        set((state) => ({ users: [user, ...state.users] }));
        return api.createUser(user).then(
          (saved) => { set((s) => ({ users: s.users.map(u => u.id === user.id ? saved : u) })); },
          (err) => {
            // Roll back the optimistic insert (e.g. a rejected duplicate
            // email must not leave a phantom row in the list) and let the
            // caller see why — mirrors deleteUser's rollback-then-throw.
            set((state) => ({ users: state.users.filter(u => u.id !== user.id) }));
            reportError('addUser', err);
            throw err;
          },
        );
      },
      updateUser: (id, data) => {
        const previous = get().users.find(u => u.id === id);
        set((state) => ({ users: state.users.map(u => u.id === id ? { ...u, ...data } : u) }));
        return api.updateUser(id, data).then(
          () => undefined,
          (err) => {
            if (previous) {
              set((state) => ({ users: state.users.map(u => u.id === id ? previous : u) }));
            }
            reportError('updateUser', err);
            throw err;
          },
        );
      },
      deleteUser: (id, opts) => {
        // Cache the removed row so a blocked/failed delete (e.g. the 409 from
        // the dependent-records guard) can be rolled back into the list.
        const removed = get().users.find((u) => u.id === id);
        set((state) => ({ users: state.users.filter(u => u.id !== id) }));
        return api.deleteUser(id, opts).then(
          () => undefined,
          (err) => {
            if (removed) {
              set((state) =>
                state.users.some((u) => u.id === id)
                  ? state
                  : { users: [removed, ...state.users] },
              );
            }
            reportError('deleteUser', err);
            throw err;
          },
        );
      },
      toggleUserActive: (id) => {
        const user = get().users.find(u => u.id === id);
        const next = !(user?.isActive ?? true);
        set((state) => ({ users: state.users.map(u => u.id === id ? { ...u, isActive: next } : u) }));
        api.updateUser(id, { isActive: next }).catch((err) => reportError('toggleUserActive', err));
      },

      // Transaction actions (write-through)
      addTransaction: (transaction) => {
        set((state) => ({ transactions: [transaction, ...state.transactions] }));
        api.createTransaction(transaction)
          .then((saved) => set((s) => ({ transactions: s.transactions.map(t => t.id === transaction.id ? saved : t) })))
          .catch((err) => reportError('addTransaction', err));
      },
      deleteTransaction: (id) => {
        set((state) => ({ transactions: state.transactions.filter(t => t.id !== id) }));
        api.deleteTransaction(id).catch((err) => reportError('deleteTransaction', err));
      },

      // Smart-lock actions (write-through)
      addSmartLock: async (input) => {
        try {
          const created = await api.createLock(input);
          set((state) => ({ smartLocks: [...state.smartLocks, created] }));
          return created;
        } catch (err) {
          reportError('addSmartLock', err);
          return null;
        }
      },
      updateSmartLock: (id, data) => {
        set((state) => ({ smartLocks: state.smartLocks.map(l => l.id === id ? { ...l, ...data } : l) }));
        api.updateLock(id, data).catch((err) => reportError('updateSmartLock', err));
      },
      deleteSmartLock: async (id) => {
        try {
          await api.deleteLock(id);
          // Server cascades accessCodes/logs for this lock — drop them
          // locally too so the UI doesn't hold on to stale rows.
          set((state) => ({
            smartLocks: state.smartLocks.filter((l) => l.id !== id),
            accessCodes: state.accessCodes.filter((c) => c.lockId !== id),
            accessLogs: state.accessLogs.filter((l) => l.lockId !== id),
          }));
          return true;
        } catch (err) {
          reportError('deleteSmartLock', err);
          return false;
        }
      },
      refreshSmartLock: async (id) => {
        try {
          const fresh = await api.refreshLock(id);
          set((state) => ({ smartLocks: state.smartLocks.map(l => l.id === id ? { ...l, ...fresh } : l) }));
        } catch (err) {
          reportError('refreshSmartLock', err);
        }
      },
      unlockSmartLock: async (id, actorName) => {
        try {
          const res = await api.unlockLock(id, actorName);
          if (res.log) set((state) => ({ accessLogs: [res.log, ...state.accessLogs] }));
          return res.unlocked;
        } catch (err) {
          reportError('unlockSmartLock', err);
          return false;
        }
      },
      createAccessCode: async (input) => {
        try {
          const created = await api.createAccessCode(input);
          set((state) => ({ accessCodes: [created, ...state.accessCodes] }));
          // The server also wrote a 'code_added' log; refresh the lock's history
          // lazily by prepending an optimistic-free entry is unnecessary, but we
          // pull fresh logs so the timeline stays accurate.
          api.getAccessLogs()
            .then((logs) => set({ accessLogs: logs }))
            .catch((err) => reportError('createAccessCode:logs', err));
          return created;
        } catch (err) {
          reportError('createAccessCode', err);
          return null;
        }
      },
      revokeAccessCode: (id) => {
        set((state) => ({
          accessCodes: state.accessCodes.map(c =>
            c.id === id ? { ...c, status: 'revoked', revokedAt: new Date().toISOString() } : c
          ),
        }));
        api.revokeAccessCode(id)
          .then(() => api.getAccessLogs().then((logs) => set({ accessLogs: logs })))
          .catch((err) => reportError('revokeAccessCode', err));
      },
      refreshLocksData: async () => {
        try {
          const [locks, logs] = await Promise.all([api.getLocks(), api.getAccessLogs()]);
          set({ smartLocks: locks, accessLogs: logs });
        } catch (err) {
          reportError('refreshLocksData', err);
        }
      },

      // Notification actions (DB-backed)
      // Local-only insert (used for optimistic client-side additions); most
      // notifications are generated server-side on events and arrive via
      // refreshNotifications().
      addNotification: (notification) => set((state) => ({
        notifications: [notification, ...state.notifications]
      })),
      refreshNotifications: async () => {
        try {
          const userId = get().currentUser?.id;
          const notifications = await api.getNotifications(userId, 50);
          set({ notifications });
        } catch (err) {
          reportError('refreshNotifications', err);
        }
      },
      markNotificationRead: (id) => {
        set((state) => ({
          notifications: state.notifications.map(n => n.id === id ? { ...n, isRead: true } : n)
        }));
        api.markNotificationRead(id).catch((err) => reportError('markNotificationRead', err));
      },
      markAllNotificationsRead: () => {
        set((state) => ({
          notifications: state.notifications.map(n => ({ ...n, isRead: true }))
        }));
        api.markAllNotificationsRead(get().currentUser?.id).catch((err) => reportError('markAllNotificationsRead', err));
      },
      clearNotifications: () => set({ notifications: [] }),

      // Payment actions (DB-backed)
      createPayment: async (input) => {
        try {
          const user = get().currentUser;
          const call = () =>
            api.createPayment({ ...input, createdBy: user?.id, createdName: user?.name });
          let created;
          try {
            created = await call();
          } catch (err) {
            // Booking creation is optimistic write-through (see addBookingSafe):
            // the store shows the new booking, and the modal closes, BEFORE its
            // POST /api/bookings round-trip actually finishes. An operator who
            // immediately opens the payment section for a booking they just
            // created can hit this exact window and get 'booking_not_found' for
            // a booking that visibly exists on screen. Retry once, briefly, but
            // only when that's plausibly what happened (the booking IS present
            // locally) — otherwise fail normally.
            const raceLikely =
              err instanceof Error &&
              err.message === 'booking_not_found' &&
              get().bookings.some((b) => b.id === input.bookingId);
            if (!raceLikely) throw err;
            await new Promise((resolve) => setTimeout(resolve, 1200));
            created = await call();
          }
          set((state) => ({ payments: [created, ...state.payments], lastPaymentError: null }));
          // A successful payment may also have generated a notification.
          get().refreshNotifications();
          return created;
        } catch (err) {
          reportError('createPayment', err);
          set({ lastPaymentError: describeApiError(err) });
          // ONE link per booking: a 409 means a still-payable link already
          // exists server-side (minted by another device, or auto-minted on
          // booking creation) that this store hasn't seen yet — pull it in so
          // the booking card swaps to its copy/open buttons instead of
          // keeping a dead "create" button.
          if (err instanceof Error && err.message === 'active_link_exists') {
            get().refreshPayments();
          }
          return null;
        }
      },
      refreshPayments: async () => {
        try {
          const payments = await api.getPayments();
          set({ payments });
        } catch (err) {
          reportError('refreshPayments', err);
        }
      },
      refreshPayment: async (id) => {
        try {
          const updated = await api.refreshPayment(id);
          set((state) => ({
            payments: state.payments.map((p) => (p.id === id ? updated : p)),
          }));
          return updated;
        } catch (err) {
          reportError('refreshPayment', err);
          return null;
        }
      },
      simulatePayment: async (id) => {
        try {
          const updated = await api.simulatePayment(id);
          set((state) => ({
            payments: state.payments.map((p) => (p.id === id ? updated : p)),
          }));
          // Settling a payment records a revenue transaction + notification.
          get().refreshNotifications();
          get().refreshDashboard();
          return updated;
        } catch (err) {
          reportError('simulatePayment', err);
          return null;
        }
      },

      fetchSubscription: async () => {
        try {
          const sub = await api.getSubscription();
          set({ subscription: sub });
          return sub;
        } catch (err) {
          reportError('fetchSubscription', err);
          return null;
        }
      },
      cancelSubscription: async () => {
        try {
          const updated = await api.cancelSubscription();
          set({ subscription: updated });
          return updated;
        } catch (err) {
          reportError('cancelSubscription', err);
          return null;
        }
      },

      // Utility: re-hydrate everything from the database.
      resetData: () => { get().hydrate(true); },
    }),
    {
      name: 'viora-store',
      // v3: data now lives in PostgreSQL; only the auth user is persisted.
      version: 3,
      // Persist ONLY the auth user. Domain data is hydrated from the DB on load,
      // so it is never stale in localStorage.
      partialize: (state) => ({
        currentUser: state.currentUser,
        impersonatorAdmin: state.impersonatorAdmin,
      }),
    }
  )
);
