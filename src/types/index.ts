// VIORA Platform Types

// ===== ROLES (7 Roles) =====
export type UserRole =
  | 'admin'           // الإدارة الرئيسية
  | 'operator'        // شركة التشغيل
  | 'cleaning_supervisor' // مشرف النظافة
  | 'cleaning_worker'     // عامل النظافة
  | 'maintenance_supervisor' // مشرف الصيانة
  | 'maintenance_worker'     // فني الصيانة
  | 'owner';          // المالك/المستثمر

// ===== ADMIN TEAM ROLES =====
// Sub-division of the `admin` super-role — the 8-role team matrix from the
// 2026-08-24 RBAC redesign (see lib/admin-roles.ts for what each role can
// reach). null = root admin / CEO (unrestricted, full access).
export type AdminRole =
  | 'product'    // مدير المنتج
  | 'tech'       // التقنية والتطوير
  | 'design'     // التصميم
  | 'marketing'  // التسويق
  | 'sales'      // المبيعات والشراكات
  | 'operations' // التشغيل
  | 'support'    // خدمة العملاء
  | 'finance';   // المالية والقانونية

// ===== USER =====
export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  /** Only set when role = 'admin'. null/undefined = root admin (full access). */
  adminRole?: AdminRole | null;
  /** Server-computed snapshot of what `adminRole` may reach right now (one
   * module → action-list slice of the live RBAC matrix, lib/admin-roles.ts).
   * Attached only when role='admin' AND adminRole is set — never persisted,
   * always recomputed at login/hydrate so client-side gating (Sidebar,
   * RouteGuard, Header) reflects live CEO edits instead of the matrix baked
   * into the JS bundle at build time. */
  moduleAccess?: Record<string, ('view' | 'create' | 'edit' | 'delete')[]>;
  avatar?: string;
  companyId?: string;
  /** The OPERATING company that created (and manages) this account. Only
   * meaningful for role 'owner' — owner creation is operator-exclusive and
   * POST /api/users stamps the creator's company here. Distinct from
   * companyId, which for an owner is their own billing shell. */
  managedByCompanyId?: string;
  /** The supervisor (cleaning_supervisor/maintenance_supervisor) this worker was
   * registered under. Only meaningful for cleaning_worker/maintenance_worker. */
  supervisorId?: string;
  /** Denormalized display fields attached server-side by GET /api/users — not
   * persisted columns. companyName is the tenant company's name (shown instead
   * of the manager's personal name in assignment pickers); supervisorName is
   * the worker's supervisor's name. Also reused as a WRITE field on
   * POST/PATCH /api/users when role = 'operator': the admin-typed operating
   * company name, from which the server creates (or renames) the Company row
   * — see AddUserModal's "اسم شركة التشغيل" field. */
  companyName?: string;
  supervisorName?: string;
  /** Self-declared payout bank account (settings «الحساب البنكي»). Carried by
   * mapUser so settlement flows (e.g. the operator's تسوية modal reading an
   * owner card) can show where to send the money. Never collected for
   * cleaning_worker/maintenance_worker. */
  bankName?: string;
  bankAccountHolder?: string;
  bankIban?: string;
  createdAt: string;
  isActive: boolean;
}

// ===== PROPERTY & UNIT =====
export type UnitStatus = 
  | 'available'      // متاحة - جاهزة للحجز
  | 'occupied'       // مشغولة - يوجد ضيف
  | 'reserved'       // محجوزة - حجز مستقبلي
  | 'cleaning'       // بانتظار التنظيف
  | 'maintenance';   // تحت الصيانة

export interface Property {
  id: string;
  name: string;
  nameAr: string;
  address: string;
  city: string;
  type: 'apartment' | 'villa' | 'studio' | 'suite';
  ownerId: string;
  /** null while the property has no operating company assigned («غير مسند»). */
  operatorId?: string;
  /** Data-isolation tenant key: the operating company that owns this property. */
  companyId?: string;
  /**
   * True when the property's own owner self-registered it (they picked the
   * operating company themselves). Governs control: a self-registered
   * property is owner+admin-exclusive — the assigned operator can still see
   * it but not edit/add units/manage documents. False (operator/admin
   * created it on the owner's behalf) keeps control shared, as before.
   */
  ownerSelfRegistered?: boolean;
  totalUnits: number;
  /** Property-level photo gallery (data-URLs). */
  images?: string[];
  createdAt: string;
}

/** Grouping category for a property document (kept loose; free-form on the API). */
export type PropertyDocumentCategory =
  | 'deed' // صك الملكية
  | 'permit' // رخصة/تصريح بلدي
  | 'insurance' // تأمين
  | 'inspection' // تقرير فحص/صيانة
  | 'floor_plan' // مخطط
  | 'other';

/**
 * A document attached DIRECTLY to a property (not to an owner).
 */
export interface PropertyDocument {
  id: string;
  title: string;
  notes?: string;
  category: PropertyDocumentCategory;
  /** Base64 data URL of the file (PDF or image). */
  fileData: string;
  fileName: string;
  fileSize: number; // bytes
  fileType: string; // mime
  /** The property this document belongs to. */
  propertyId: string;
  companyId?: string;
  uploadedBy?: string;
  uploaderName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Unit {
  id: string;
  propertyId: string;
  unitNumber: string;
  floor: number;
  bedrooms: number;
  bathrooms: number;
  status: UnitStatus;
  smartLockId?: string;
  pricePerNight: number;
  images: string[];
  /** Free-text entry/access instructions for managers and guests. */
  accessInstructions?: string;
  /** Per-unit default check-in time ("HH:mm", 24h) used to seed bookings. */
  defaultCheckIn?: string;
  /** Per-unit default check-out time ("HH:mm", 24h) used to seed bookings. */
  defaultCheckOut?: string;
  /** Inbound iCal feed URLs from external channels (Airbnb/Booking/Agoda...). */
  channelLinks?: ChannelLink[];
  /**
   * Denormalized, attached server-side by GET /api/units only: the parent
   * property's owner name/phone and operating-company name. Lets a cleaning/
   * maintenance supervisor — whose own `/api/users` view is narrowed to just
   * their crew (see isVisibleToOperator-style scoping in api/users/route.ts)
   * and who has no access to the Owners/Clients pages — still see who to
   * contact about a unit their tasks touched, without granting them those
   * pages. Always the same values an admin/operator could already see
   * elsewhere; harmless to include for every role.
   */
  ownerName?: string;
  ownerPhone?: string;
  companyName?: string;
}

/** Grouping category for a unit document (kept loose; free-form on the API). */
export type UnitDocumentCategory =
  | 'inventory' // قائمة الجرد/المحتويات
  | 'manual' // دليل أجهزة/تشغيل
  | 'insurance' // تأمين
  | 'inspection' // تقرير فحص/صيانة
  | 'floor_plan' // مخطط الوحدة
  | 'other';

/** A document attached DIRECTLY to a unit (mirrors PropertyDocument at unit level). */
export interface UnitDocument {
  id: string;
  title: string;
  notes?: string;
  category: UnitDocumentCategory;
  /** Base64 data URL of the file (PDF or image). */
  fileData: string;
  fileName: string;
  fileSize: number; // bytes
  fileType: string; // mime
  /** The unit this document belongs to. */
  unitId: string;
  companyId?: string;
  uploadedBy?: string;
  uploaderName?: string;
  createdAt: string;
  updatedAt: string;
}

// ===== CHANNEL SYNC (iCal) =====
export type ChannelPlatform =
  | 'airbnb'
  | 'booking_com'
  | 'agoda'
  | 'expedia'
  | 'vrbo'
  | 'almosafer'
  | 'other';

/**
 * Platforms integrated via a real-time API + webhook (not iCal polling).
 * Bookings/cancellations from these arrive instantly at the webhook listener
 * instead of being discovered on the next iCal sweep.
 */
export const API_CHANNEL_PLATFORMS: ChannelPlatform[] = ['almosafer'];

/** True when a platform is a real-time API channel rather than iCal-only. */
export function isApiChannel(platform: ChannelPlatform): boolean {
  return API_CHANNEL_PLATFORMS.includes(platform);
}

export interface ChannelLink {
  id: string;
  platform: ChannelPlatform;
  /** The external .ics feed URL we import availability from. */
  icalUrl: string;
  /** Whether this link is actively synced. */
  enabled: boolean;
  /** ISO timestamp of the last successful import. */
  lastSyncedAt?: string;
  /** Result summary of the last sync. */
  lastSyncStatus?: 'success' | 'error' | 'never';
  lastSyncMessage?: string;
  /** How many busy events were imported on the last successful sync. */
  lastImportedCount?: number;
  /** Sync direction: import-only, export-only, or bi-directional. */
  syncDirection?: SyncDirection;
  /** ISO timestamp of the last outbound push to the external platform. */
  lastPushedAt?: string;
  /** Result summary of the last outbound push. */
  lastPushStatus?: 'success' | 'error' | 'never';
  lastPushMessage?: string;
  /** How many events were published on the last successful push. */
  lastExportedCount?: number;
  /** When true, VIORA pushes the unit's nightly rate to this channel too. */
  priceSyncEnabled?: boolean;
  /** Last nightly rate (SAR) pushed to this channel. */
  lastPushedRate?: number;
  /** ISO timestamp of the last successful rate push. */
  lastRateSyncedAt?: string;
  /** Shared secret authenticating inbound webhook calls (API channels). */
  webhookSecret?: string;
  /** The channel's own listing/account id (API channels). */
  externalListingId?: string;
}

export type SyncDirection = 'import' | 'export' | 'both';

// ===== BOOKING =====
/**
 * Where a booking came from.
 *
 * INVARIANT: every ChannelPlatform maps to its OWN member here. The channel
 * cancellation diff scopes "which bookings belong to this feed" by `source`,
 * so two platforms sharing one source would each read the other's bookings as
 * missing and cancel them. Adding a ChannelPlatform means adding a
 * BookingSource — see PLATFORM_TO_SOURCE in lib/channels/reconcile.ts.
 */
export type BookingSource =
  | 'airbnb'
  | 'booking_com'
  | 'agoda'
  | 'expedia'
  | 'almatar'
  | 'almosafer'
  | 'vrbo'
  | 'other'
  | 'manual';

export type BookingStatus = 
  | 'confirmed' 
  | 'checked_in' 
  | 'checked_out' 
  | 'cancelled';

export interface Booking {
  id: string;
  unitId: string;
  propertyId: string;
  ownerId: string;
  operatorId: string;
  guestName: string;
  guestPhone: string;
  guestEmail?: string;
  source: BookingSource;
  status: BookingStatus;
  checkIn: string;
  checkOut: string;
  totalAmount: number;
  commission: number;
  /** Number of nights (derived from check-in/check-out; min 1). */
  nightsCount?: number;
  /** Number of guests staying in the unit. */
  guestsCount?: number;
  notes?: string;
  smartLockCode?: string;
  /** External-channel UID (iCal feed / API). Null for manual VIORA bookings. */
  externalUid?: string;
  /** Reason recorded when a channel booking is cancelled by the engine. */
  cancelReason?: string;
  /** ISO timestamp the booking was cancelled. */
  cancelledAt?: string;
  createdAt: string;
  /**
   * Set ONLY on the response of a PATCH that lowered totalAmount below what
   * was already paid — a one-time signal for the caller to show a toast, not
   * a persisted field (never present on GET/hydration reads). See
   * PATCH /api/bookings/[id] and summarizeBookingPayments's `overpaidMinor`
   * for the always-current, persistent version of this same signal.
   */
  paymentWarning?: { totalMinor: number; paidMinor: number; overpaidMinor: number } | null;
  /**
   * Set ONLY on the response of a PATCH that changed dates/unit on a booking
   * whose unit has no configured pricePerNight — the server could not
   * recompute totalAmount, so it's left untouched and the caller must set it
   * manually. Not a persisted field.
   */
  priceRecalcWarning?: boolean;
}

// ===== TASKS (5 Statuses) =====
export type TaskStatus = 
  | 'new'          // جديدة
  | 'assigned'     // تم الإسناد
  | 'in_progress'  // قيد التنفيذ
  | 'completed'    // مكتملة
  | 'approved';    // معتمدة

/**
 * Task category.
 *
 * The three BUILT-IN categories are always available:
 *   - 'cleaning'    (تنظيف)
 *   - 'maintenance' (صيانة)
 *   - 'general'     (مهام عامة)
 * Admins may also define CUSTOM categories (stored in TaskCategory); their `key`
 * is used here as a free-form string. The `(string & {})` keeps IDE
 * autocompletion for the built-ins while still accepting any custom key.
 */
export type BuiltinTaskType = 'cleaning' | 'maintenance' | 'general';
export type TaskType = BuiltinTaskType | (string & {});

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';

// ===== FLEXIBLE SCHEDULING =====
/** How often a task repeats. 'none' = a one-off (the default). */
export type RecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly';

/**
 * Recurring-task configuration. When `frequency` is 'none' the task is a single
 * occurrence; otherwise it repeats every `interval` units of `frequency` from
 * its scheduled start, optionally until `until` (inclusive, YYYY-MM-DD).
 */
export interface TaskRecurrence {
  frequency: RecurrenceFrequency;
  /** Repeat every N periods (e.g. every 2 weeks). Defaults to 1. */
  interval?: number;
  /** Optional end date (inclusive, YYYY-MM-DD). Open-ended when omitted. */
  until?: string;
}

/**
 * An admin-defined custom task category. The three built-ins
 * (cleaning/maintenance/general) are NOT stored here — they are provided by the
 * app; this model only holds categories an admin creates at runtime.
 */
export interface TaskCategory {
  id: string;
  /** Stable key stored on Task.type (e.g. 'inspection'). */
  key: string;
  /** Arabic display label (e.g. 'تفتيش'). */
  labelAr: string;
  /** Tailwind color token family used for chips/dots (e.g. 'violet'). */
  color: string;
  createdAt: string;
}

// ===== STORE / MARKETPLACE =====
export interface Product {
  id: string;
  /** Arabic display name (e.g. 'قفل ذكي VIORA'). */
  nameAr: string;
  /** Category key — see `ProductCategory` in `lib/store-products.ts` (amenities/cleaning/linen/kitchen/maintenance). */
  category: string;
  /** Whole SAR, no minor units. */
  price: number;
  /** Arabic unit of sale (e.g. 'قطعة', 'طقم'). */
  unit: string;
  description: string;
  /** Single-emoji logo/thumbnail, picked from a curated palette. */
  emoji?: string;
  image?: string;
  createdAt: string;
}

// ===== STORE ORDER REQUESTS (no payment — admin confirms/rejects/fulfills) =====

export type OrderStatus = 'pending' | 'confirmed' | 'rejected' | 'fulfilled' | 'cancelled';

export interface OrderItem {
  id: string;
  productId?: string;
  /** Snapshot at order time — survives the product changing or being deleted. */
  nameAr: string;
  price: number;
  unit: string;
  quantity: number;
}

export interface Order {
  id: string;
  status: OrderStatus;
  companyId: string;
  requestedById: string;
  respondedById?: string;
  respondedAt?: string;
  note?: string;
  totalAmount: number;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
  /** Attached for the admin review list. */
  requesterName?: string;
  responderName?: string;
  companyName?: string;
}

// ===== TASK AUDIT TRAIL =====
/** A lifecycle transition that can be recorded in a task's audit log. */
export type TaskAction =
  | 'created'
  | 'assign'
  | 'start'
  | 'complete'
  | 'approve'
  | 'reject'
  | 'note'; //  free-form note added by a supervisor (does NOT change status)

/**
 * One immutable entry in a task's audit trail. Records WHO performed WHICH
 * action, WHEN, and the status change it produced.
 */
export interface TaskAuditEntry {
  id: string;
  action: TaskAction;
  /** Status before the action (undefined for the initial 'created' entry). */
  fromStatus?: TaskStatus;
  /** Status after the action. */
  toStatus: TaskStatus;
  /** Id of the user who performed the action. */
  actorId: string;
  /** Cached display name of the actor at the time of the action. */
  actorName: string;
  /** Cached role of the actor at the time of the action. */
  actorRole: UserRole;
  /** ISO timestamp of when the action happened. */
  at: string;
  /** Optional free-text note (e.g. rejection reason). */
  note?: string;
}

/**
 * A single checklist item on a task. The operating company defines the list
 * when creating the task; the assigned worker ticks each item off as they do
 * it, and (by policy) must complete every item before the task can be closed.
 */
export interface ChecklistItem {
  id: string;
  /** What the worker has to do/verify (Arabic label). */
  label: string;
  /** Whether the worker has confirmed this item is done. */
  done: boolean;
  /** ISO timestamp when it was ticked (set the moment `done` flips true). */
  doneAt?: string;
  /** Id of the worker who ticked it. */
  doneBy?: string;
}

export interface Task {
  id: string;
  type: TaskType;
  unitId: string;
  propertyId: string;
  bookingId?: string;
  /**
   * Links a maintenance task back to the operational task it was spawned from
   * (e.g. a cleaner reporting a fault during a cleaning job). Enables tracing
   * the relationship in both directions.
   */
  relatedTaskId?: string;
  status: TaskStatus;
  priority: TaskPriority;
  title: string;
  description?: string;
  assignedTo?: string;
  assignedCompany?: string;
  /** Operating company that owns the task (= the property's company). */
  companyId?: string;
  /** Cleaning/maintenance company executing the task. */
  assigneeCompanyId?: string;
  /** Photos of the reported problem, attached by the creator at report time. */
  photoReport?: string[];
  /** "Arrival" photos the assigned worker captures when STARTING the task. */
  photoBefore?: string[];
  /** "Completion" photos the assigned worker captures when FINISHING the task. */
  photoAfter?: string[];
  scheduledDate: string;
  /**
   * Optional precise START of the task's time window (full ISO datetime).
   * When present it supersedes `scheduledDate` for time-slot display; the date
   * portion still mirrors `scheduledDate` for backward compatibility.
   */
  startTime?: string;
  /** Optional END of the task's time window (full ISO datetime). */
  endTime?: string;
  /**
   * Recurring configuration. Absent/`frequency:'none'` => a one-off task.
   * Calendar views expand recurring tasks into per-occurrence entries.
   */
  recurrence?: TaskRecurrence;
  completedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  createdAt: string;
  createdBy: string;
  /** Immutable, append-only history of every lifecycle action on this task. */
  auditLog?: TaskAuditEntry[];
  /**
   * Quality checklist defined by the operating company. The worker ticks each
   * item; completing the task requires every item to be done.
   */
  checklist?: ChecklistItem[];

  // ----- Maintenance completion report (filled by the technician on complete) -----
  /** Classified fault type (maintenance tasks only). */
  faultType?: MaintenanceFaultType;
  /** Free-text notes the technician records when finishing the job. */
  technicianNotes?: string;
  /** Spare parts consumed during the repair. */
  spareParts?: string[];
  /** Cost of the repair (parts + labor), in SAR. */
  cost?: number;
}

// ===== MAINTENANCE =====
export type MaintenanceFaultType = 
  | 'electrical' 
  | 'plumbing' 
  | 'hvac' 
  | 'structural' 
  | 'appliance' 
  | 'other';

export interface MaintenanceReport {
  id: string;
  taskId: string;
  unitId: string;
  propertyId: string;
  faultType: MaintenanceFaultType;
  priority: TaskPriority;
  description: string;
  technicianNotes?: string;
  spareParts?: string[];
  cost?: number;
  photoBefore: string[];
  photoAfter: string[];
  createdAt: string;
  resolvedAt?: string;
}

// ===== FINANCIAL =====
export type TransactionType =
  | 'revenue'
  | 'expense'
  | 'commission'
  | 'adjustment' // manual +/- correction, not tied to a booking
  | 'corrective_entry' // reversal / reclassification of a prior entry
  | 'settlement' // owner settlement payout (ledger side)
  | 'transfer'; // internal movement between accounts (ledger side)

// ===== ADMINISTRATIVE FEE + TWO-PARTY LEDGER (الحسابات الجارية) =====

/** Who the ADMIN HUB is transacting with (every Transaction has exactly one). */
export type PartyType = 'owner' | 'company' | 'vendor' | 'guest' | 'staff' | 'unassigned';
/** Which way money moved RELATIVE TO THE ADMIN HUB. */
export type TxDirection = 'inbound' | 'outbound';
/** on_top: fee is EXTRA, billed to the payer. deducted: fee is INSIDE `amount`. */
export type AdminFeeMode = 'on_top' | 'deducted';

export interface Transaction {
  id: string;
  bookingId?: string;
  /** Optional: corrective/adjustment/transfer entries need not tie to a property. */
  propertyId?: string;
  unitId?: string;
  /** Optional: corrective/adjustment entries need not tie to an owner. */
  ownerId?: string;
  companyId?: string;
  type: TransactionType;
  /** Whole SAR. Sign convention: positive = credit-like (revenue/settlement in),
   *  negative = debit-like (expense/commission/payout out). Adjustments may be
   *  either sign. */
  amount: number;
  description: string;
  category: string;
  date: string;
  createdAt: string;
  /** Free-text audit note (adjustments / corrective entries). */
  notes?: string;
  /** For a corrective_entry: id of the transaction it reverses/corrects. */
  reversesId?: string;
  /** Administrative fee magnitude (whole SAR), SIGNED negative on the
   *  corrective_entry that reverses one. 0 on legacy rows and exempt types. */
  adminFee?: number;
  /** Rate snapshot (percent) applied when this row was written. */
  adminFeeRate?: number;
  adminFeeMode?: AdminFeeMode;
  /** Two-party model: who the counterparty was, and which way money moved
   *  relative to the admin hub. Undefined on legacy (pre-migration) rows. */
  counterpartyType?: PartyType;
  counterpartyId?: string;
  counterpartyName?: string;
  direction?: TxDirection;
  /** Payment that produced this revenue transaction (settlement or manual-cash path). */
  sourcePaymentId?: string;
}

// ===== TRANSFERS & OWNER SETTLEMENTS =====

export type TransferType = 'internal' | 'owner_settlement';
export type TransferStatus = 'pending' | 'completed' | 'failed' | 'canceled';

export interface Transfer {
  id: string;
  type: TransferType;
  status: TransferStatus;
  /** Whole SAR, always positive; direction implied by from/to accounts.
   *  For an owner_settlement this is the NET actually wired (gross − adminFee). */
  amount: number;
  currency: string;
  fromAccount: string;
  toAccount: string;
  /** Set for owner_settlement transfers. */
  ownerId?: string;
  companyId?: string;
  reference?: string;
  description: string;
  notes?: string;
  /** Ids of the Transaction rows this transfer produced (audit link). */
  ledgerTxIds: string[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  executedAt?: string;
  /** Pre-fee gross the party was entitled to (owner_settlement only). */
  grossAmount?: number;
  /** Administrative fee deducted from `grossAmount` to arrive at `amount`. */
  adminFee?: number;
}

export interface FinancialSummary {
  totalRevenue: number;
  totalExpenses: number;
  totalCommissions: number;
  netProfit: number;
  period: string;
}

// ===== OWNER FINANCE (commission engine + payouts) =====

/** How a commission is derived from a booking. */
export type CommissionBasis = 'percentage' | 'flat';

/**
 * A reusable rule the commission engine applies to bookings to derive operator
 * commission automatically. Scoping (most specific wins): a rule can target one
 * owner, one property, and/or one booking source; leaving a dimension null makes
 * it a wildcard. When several rules match, the highest `priority` wins.
 */
export interface CommissionRule {
  id: string;
  name: string;
  basis: CommissionBasis;
  /** For percentage basis: 0..100 (e.g. 12.5). Ignored for flat. */
  rate: number;
  /** For flat basis: whole SAR per booking. Ignored for percentage. */
  flatAmount: number;
  ownerId?: string;
  propertyId?: string;
  source?: BookingSource;
  priority: number;
  isActive: boolean;
  companyId?: string;
  createdAt: string;
}

/**
 * A per-booking payout ledger row linking an OWNER to a BOOKING. Captures the
 * gross, the engine-computed commission, attributed expenses, and the net
 * payable, plus a settlement flag.
 */
export interface OwnerAccount {
  id: string;
  ownerId: string;
  bookingId: string;
  propertyId: string;
  grossAmount: number;
  commission: number;
  expenses: number;
  netPayable: number;
  ruleId?: string;
  paidOut: boolean;
  paidAt?: string;
  companyId?: string;
  createdAt: string;
}

/** One line of an owner account statement (a single booking's payout math). */
export interface OwnerStatementLine {
  bookingId: string;
  propertyName: string;
  unitLabel: string;
  guestName: string;
  source: BookingSource;
  checkIn: string;
  checkOut: string;
  nights: number;
  gross: number;
  commission: number;
  commissionRuleName?: string;
  expenses: number;
  netPayable: number;
  paidOut: boolean;
}

/** A fully-computed account statement scoped to a single owner. */
export interface OwnerStatement {
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  /** Optional date window applied to the statement. */
  from?: string;
  to?: string;
  generatedAt: string;
  lines: OwnerStatementLine[];
  totals: {
    gross: number;
    commission: number;
    expenses: number;
    netPayable: number; // total owed to owner across all lines
    paidOut: number; // portion already settled
    balanceDue: number; // netPayable still outstanding (unpaid)
    bookings: number;
    properties: number;
    units: number;
  };
}

// ===== CURRENT ACCOUNTS (الحسابات الجارية) — party balances vs. the admin hub =====
//
// Sign model, from the ADMIN HUB's point of view (whole SAR):
//   net > 0  -> «له»   the admin OWES this party        (a liability)
//   net < 0  -> «عليه» this party OWES the admin        (a receivable)
// `adminFees` is REPORTED only and deliberately excluded from `net` — the fee
// never moves a party's balance (see lib/finance/party-accounts.ts header).

export interface PartyAccount {
  partyType: PartyType;
  partyId: string;
  partyName: string;
  /** له — sum of positive deltas. */
  credit: number;
  /** عليه — sum of |negative deltas|. */
  debit: number;
  /** Administrative fees charged on this party's rows; reported, not netted. */
  adminFees: number;
  /** credit − debit. */
  net: number;
  entryCount: number;
  lastActivity?: string;
}

export interface PartyAccountsResult {
  parties: PartyAccount[];
  totals: {
    totalCredit: number;
    totalDebit: number;
    net: number;
    totalAdminFees: number;
    partyCount: number;
    entryCount: number;
  };
  from?: string;
  to?: string;
  generatedAt: string;
}

// ===== NOTIFICATIONS =====
export type NotificationType = 
  | 'booking_new' 
  | 'booking_checkout' 
  | 'task_created' 
  | 'task_assigned' 
  | 'task_completed' 
  | 'maintenance_urgent'
  | 'lock_low_battery'
  | 'financial_report'
  | 'message_sent'
  | 'company_registered'
  | 'company_paid'
  | 'subscription_renewed'
  | 'subscription_payment_failed'
  | 'subscription_payment_due'
  | 'subscription_canceled'
  | 'booking_cancelled'
  | 'channel_booking_new'
  | 'trial_started'
  | 'trial_expired'
  | 'trial_extension_requested'
  | 'trial_extension_approved'
  | 'contact_request_new'
  | 'company_partnership_requested'
  | 'company_partnership_approved'
  | 'company_partnership_rejected'
  | 'company_partnership_ended'
  | 'payment_failed'
  | 'payment_after_cancel'
  | 'channel_request_submitted'
  | 'channel_request_link_ready'
  | 'channel_request_connected'
  | 'channel_request_rejected'
  | 'order_requested'
  | 'order_status_changed';

export interface Notification {
  id: string;
  /** Recipient user id, or null for a broadcast/system-wide notification. */
  userId?: string;
  type: NotificationType;
  title: string;
  titleAr: string;
  message: string;
  messageAr: string;
  isRead: boolean;
  actionUrl?: string;
  createdAt: string;
}

// ===== MESSAGING (email / SMS / WhatsApp) =====
export type MessageChannel = 'email' | 'sms' | 'whatsapp';
export type MessageStatus = 'queued' | 'sent' | 'delivered' | 'failed';

export interface Message {
  id: string;
  channel: MessageChannel;
  status: MessageStatus;
  to: string;
  subject?: string;
  body: string;
  providerId?: string;
  provider: string;
  error?: string;
  bookingId?: string;
  createdAt: string;
}

// ===== PAYMENTS (Tap) =====
export type PaymentStatus =
  | 'initiated'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'canceled'
  | 'expired'
  | 'voided';

/** What the payment link collects against the booking total. */
export type PaymentType = 'deposit' | 'remaining' | 'full' | 'custom' | 'subscription';

export interface Payment {
  id: string;
  /** Amount in the smallest currency unit (halalas for SAR). */
  amount: number;
  currency: string;
  description: string;
  status: PaymentStatus;
  type: PaymentType;
  /** Hosted checkout URL to send to the guest. */
  url?: string;
  providerId?: string;
  provider: string;
  method?: string;
  paidAt?: string;
  expiresAt?: string;
  createdBy?: string;
  createdName?: string;
  bookingId?: string;
  companyId?: string;
  /** Set on every subscribe/renewal charge for a Subscription. */
  subscriptionId?: string;
  createdAt: string;
}

// ===== SUBSCRIPTIONS (recurring billing) =====
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled';

export interface Subscription {
  id: string;
  companyId: string;
  planId: string;
  status: SubscriptionStatus;
  trialEndsAt?: string;
  currentPeriodStart: string;
  /** Next charge date (also the trial end date while trialing). */
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt?: string;
  failedAttempts: number;
  /** Display-only saved-card info (no PAN is ever stored). */
  cardBrand?: string;
  cardLast4?: string;
  createdAt: string;
  updatedAt: string;
  /** Attached for the dashboard billing card. */
  planName?: string;
  planPriceMinor?: number;
  planCurrency?: string;
}

// ===== SMART LOCKS =====
export type LockProvider = 'ttlock' | 'yale' | 'nuki' | 'igloohome' | 'mock';

export type LockStatus = 'online' | 'offline' | 'low_battery';

export type AccessCodeType = 'guest' | 'cleaning' | 'maintenance' | 'master';

export type AccessCodeStatus = 'active' | 'scheduled' | 'expired' | 'revoked';

export type AccessEventType =
  | 'unlock'
  | 'lock'
  | 'failed'
  | 'code_added'
  | 'code_revoked';

/** A physical smart lock installed on a unit. */
export interface SmartLock {
  id: string;
  name: string;
  provider: LockProvider;
  externalId?: string;
  status: LockStatus;
  /** Battery percentage 0-100. */
  battery: number;
  lastSeenAt?: string;
  unitId: string;
  createdAt: string;
  /** Codes currently provisioned on this lock (optional, when included). */
  accessCodes?: AccessCode[];
}

/** A time-bounded PIN provisioned on a lock. */
export interface AccessCode {
  id: string;
  code: string;
  label: string;
  type: AccessCodeType;
  status: AccessCodeStatus;
  validFrom: string;
  validTo: string;
  lockId: string;
  bookingId?: string;
  issuedTo?: string;
  createdAt: string;
  revokedAt?: string;
  /** Vendor's own handle for this code (e.g. TTLock keyboardPwdId). */
  externalCodeId?: string;
}

/** An immutable access/event record for a lock. */
export interface AccessLog {
  id: string;
  event: AccessEventType;
  actorName?: string;
  codeUsed?: string;
  note?: string;
  at: string;
  lockId: string;
}

// ===== DASHBOARD STATS =====
export interface DashboardStats {
  totalProperties: number;
  totalUnits: number;
  occupancyRate: number;
  activeBookings: number;
  pendingTasks: number;
  monthlyRevenue: number;
  monthlyExpenses: number;
  unitsByStatus: Record<UnitStatus, number>;
  /**
   * Owner sessions only: the operating company/companies this owner is
   * affiliated with, for the «أنت تابع لشركة التشغيل» card on their home page.
   * Empty when the owner is not linked to one yet; more than one only for
   * legacy owners whose properties are operated by different companies.
   * Resolved server-side by operatorCompaniesForOwner().
   */
  operatorCompanies?: { id: string; name: string }[];
  /**
   * Admin sessions only: unique visitors to the public marketing site (one
   * per browser, counted by SiteVisitor rows) — total and seen-today. Fed by
   * the anonymous POST /api/site-visits ping from SiteVisitTracker.
   */
  siteVisitors?: number;
  siteVisitorsToday?: number;
}

/**
 * Platform-level KPIs for the system manager (admin) dashboard. Aggregated
 * across every tenant — NOT scoped to a single company. Monetary figures are
 * reported in major units (SAR).
 */
export interface PlatformStats {
  /** Total registered companies (all statuses). */
  totalCompanies: number;
  companiesByType: Record<CompanyType, number>;
  companiesByStatus: Record<CompanyStatus, number>;
  /** Companies currently active (paying / approved). */
  activeCompanies: number;
  /** Onboarding requests needing attention (pending + awaiting payment). */
  pendingRequests: number;
  /** Newly registered companies awaiting admin review. */
  pendingReview: number;
  /** Approved companies waiting to pay the subscription. */
  awaitingPayment: number;
  /** Monthly recurring revenue from active subscriptions (SAR/month). */
  mrr: number;
  /** Lifetime collected from settled subscription payments (SAR). */
  subscriptionRevenueTotal: number;
  /** Subscription revenue settled in the current month (SAR). */
  subscriptionRevenueThisMonth: number;
  totalUsers: number;
  activeUsers: number;
  /** Properties under management across all tenants. */
  totalProperties: number;
  totalUnits: number;
  /** Active-tenant count per plan, for the plan distribution chart. */
  planDistribution: {
    id: string;
    name: string;
    priceMinor: number;
    period: 'monthly' | 'yearly';
    activeCompanies: number;
  }[];
  // Department-specific counters (populated by /api/admin/overview).
  /** Open (non-terminal) tasks across all tenants. */
  openTasks?: number;
  /** Urgent open maintenance requests. */
  urgentMaintenance?: number;
  /** Open support tickets. */
  openSupportTickets?: number;
  /** New contact-request leads not yet followed up. */
  newContactRequests?: number;
  /** Trial-extension requests pending admin review. */
  pendingTrialExtensions?: number;
}

/** One row of the admin's per-account revenue breakdown (GET /api/admin/overview/accounts). */
export interface AdminAccountRevenue {
  id: string;
  name: string;
  type: CompanyType;
  status: CompanyStatus;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  planName: string | null;
  signupDate: string;
  activatedAt: string | null;
  subscriptionStatus: 'trialing' | 'active' | 'past_due' | 'canceled' | null;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  /** Lifetime revenue collected from this account, in halalas. */
  totalRevenueMinor: number;
}

// ===================== AUTOMATION =====================

/** Event that fires an automation rule. Mirrors AutomationTrigger enum. */
export type AutomationTrigger =
  | 'booking_created'
  | 'booking_checked_in'
  | 'booking_checked_out'
  | 'booking_cancelled'
  | 'booking_dates_changed'
  | 'payment_completed'
  | 'task_completed'
  | 'before_checkin'
  | 'before_checkout';

/** Type of action an automation rule performs. */
export type AutomationActionType =
  | 'create_cleaning_task'
  | 'create_maintenance_task'
  | 'send_message_guest'
  | 'send_message_cleaning'
  | 'send_lock_code'
  | 'create_notification'
  | 'send_payment_link';

/** A single configured action inside a rule. */
export interface AutomationAction {
  type: AutomationActionType;
  /** Free-form params, e.g. { message, channel, priority, company, phone }. */
  params?: Record<string, unknown>;
}

/** Optional matching conditions, e.g. { source: 'airbnb' }. */
export interface AutomationConditions {
  source?: BookingSource;
  propertyId?: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  description?: string;
  trigger: AutomationTrigger;
  enabled: boolean;
  isSystem: boolean;
  offsetHours?: number;
  actions: AutomationAction[];
  conditions: AutomationConditions;
  createdAt: string;
  updatedAt: string;
}

/** One recorded action outcome within a rule run. */
export interface AutomationLogActionDetail {
  type: AutomationActionType;
  ok: boolean;
  detail?: string;
}

export interface AutomationLog {
  id: string;
  ruleId: string;
  ruleName: string;
  trigger: AutomationTrigger;
  success: boolean;
  summary: string;
  bookingId?: string;
  detail: AutomationLogActionDetail[];
  createdAt: string;
}

// ===================== PLANS & COMPANIES (SaaS) =====================

export type PlanAudience = 'operator' | 'cleaning' | 'maintenance' | 'owner' | 'all';
export type BillingPeriod = 'monthly' | 'yearly';

export interface Plan {
  id: string;
  name: string;
  slug: string;
  description?: string;
  /** Price in halalas (smallest unit). 0 = free. Ignored when isCustomPrice is true. */
  priceMinor: number;
  /** True => show "حسب الطلب" / "Custom" instead of priceMinor. */
  isCustomPrice: boolean;
  currency: string;
  period: BillingPeriod;
  audience: PlanAudience;
  features: string[];
  /** Capacity limits; -1 = unlimited. */
  maxUnits: number;
  maxUsers: number;
  highlighted: boolean;
  visible: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type CompanyType = 'operator' | 'cleaning' | 'maintenance' | 'owner';
export type CompanyStatus =
  | 'pending'
  | 'awaiting_payment'
  | 'active'
  | 'suspended'
  | 'rejected';

/** Why a `suspended` Company is suspended — informational, drives the admin badge + which dashboard screen a suspended user sees. */
export type SuspensionReason =
  | 'trial_expired'
  | 'payment_failed'
  | 'payment_due'
  | 'canceled'
  | 'admin_action';

export interface Company {
  id: string;
  name: string;
  type: CompanyType;
  status: CompanyStatus;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  crNumber?: string;
  vatNumber?: string;
  planId?: string;
  approvedAt?: string;
  activatedAt?: string;
  paymentId?: string;
  adminNote?: string;
  /** Admin override of the plan's maxUnits for this account; null/undefined = use the plan's default. -1 = unlimited. */
  unitLimitOverride?: number | null;
  /** Set only for billing-shell companies (type `owner`): the owner User this company bills on behalf of. */
  ownerUserId?: string | null;
  /** No-card free trial deadline (self-serve signup with no plan chosen). Null once a plan is picked or an admin activates the company. */
  trialEndsAt?: string | null;
  /** Set while `status === 'suspended'`; cleared on reactivation. */
  suspensionReason?: SuspensionReason | null;
  /** Per-tenant override of the platform administrative fee rate (percent).
   *  null/undefined = inherit the platform default. See lib/finance/admin-fee.ts. */
  adminFeeRate?: number | null;
  createdAt: string;
  updatedAt: string;
}

// ===================== COMPANY SERVICE AREAS (cleaning/maintenance coverage) =====================

/** One city a cleaning/maintenance company serves. Empty `neighborhoods` = the whole city. */
export interface CompanyServiceArea {
  city: string;
  neighborhoods: string[];
}

// ===================== TRIAL EXTENSION REQUESTS =====================

export type TrialExtensionStatus = 'pending' | 'approved' | 'rejected';

export interface TrialExtensionRequest {
  id: string;
  companyId: string;
  status: TrialExtensionStatus;
  daysRequested: number;
  requestedById: string;
  reviewedById?: string;
  reviewedAt?: string;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
  /** Attached for the admin review list. */
  companyName?: string;
  requesterName?: string;
}

// ===================== COMPANY PARTNERSHIPS (operator <-> executor) =====================

export type CompanyPartnershipStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'ended';

export interface CompanyPartnership {
  id: string;
  status: CompanyPartnershipStatus;
  operatorCompanyId: string;
  executorCompanyId: string;
  /** 'cleaning' | 'maintenance' — copied from the executor company at creation. */
  executorType: CompanyType;
  requestedById: string;
  respondedById?: string;
  respondedAt?: string;
  note?: string;
  backfilled?: boolean;
  /** true = created ALREADY-APPROVED because the operator itself founded the
   * executor company (POST /api/companies/executor) — no handshake existed
   * to run. Distinguishes founded partners from negotiated ones. */
  autoCreated?: boolean;
  createdAt: string;
  updatedAt: string;
  /** Attached for the inbox/outbox/directory lists. */
  operatorCompanyName?: string;
  executorCompanyName?: string;
  requesterName?: string;
  responderName?: string;
}

// ============== CHANNEL CONNECTION REQUESTS (Channex OTA linking) ==============

export type ChannelRequestStatus =
  | 'pending'
  | 'awaiting_link'
  | 'link_sent'
  | 'in_progress'
  | 'connected'
  | 'failed'
  | 'rejected'
  | 'cancelled';

/**
 * One field of a platform's connection form, exactly as Channex declares it
 * (`GET /channels/list` → adapter `params`). VIORA renders these dynamically —
 * "Booking.com needs a hotel id" is Channex's statement, not ours.
 */
export interface ChannelAdapterParam {
  key: string;
  position: number;
  /**
   * 'string'/'password'/'number'/'integer'/'slug' → text input · 'boolean' →
   * toggle · 'switch' → two-option segmented control · 'select' → dropdown ·
   * 'hidden' → never rendered. Anything unrecognised falls back to text.
   */
  type: string;
  title: string;
  default?: string;
  options?: { value: string; label: string }[];
  /** Channex fills this itself (e.g. Airbnb's OAuth `code`) — never ask for it. */
  hidden: boolean;
  /** Hide this field while `field` holds `equals` (Channex's only rule kind). */
  hideWhen?: { field: string; equals: string };
  required: boolean;
}

/** One connectable platform in the request form's picker. */
export interface ChannelAdapter {
  code: string;
  title: string;
  kind: string;
  params: ChannelAdapterParam[];
  /** true ⇒ no credentials to type; the operator needs an authorization link. */
  oauth: boolean;
}

/**
 * An operating company's request to connect one of its properties to one OTA.
 * Submitted from the property card, fulfilled by a platform admin at /channels.
 */
export interface ChannelConnectionRequest {
  id: string;
  status: ChannelRequestStatus;
  channelCode: string;
  channelTitle: string;
  oauth: boolean;
  /** Operator-entered values keyed by the adapter's param keys. Secrets masked. */
  settings: Record<string, string>;
  /** Keys in `settings` whose value is masked rather than real. */
  maskedKeys: string[];
  channexChannelId?: string;
  authUrl?: string;
  authUrlExpiresAt?: string;
  adminNote?: string;
  error?: string;
  propertyId: string;
  companyId?: string;
  requestedById: string;
  reviewedById?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Attached for the admin console list. */
  propertyName?: string;
  companyName?: string;
  requesterName?: string;
  reviewerName?: string;
  unitCount?: number;
  /** Whether the property is already provisioned in Channex. */
  channexPropertyId?: string;
}

// ===================== CONTACT REQUESTS (lead capture) =====================

export interface ContactRequest {
  id: string;
  companyName: string;
  fullName: string;
  email: string;
  phone: string;
  /** null = new/unreviewed; set = archived ("تم التواصل"). */
  contactedAt?: string | null;
  contactedById?: string | null;
  createdAt: string;
}

// ===================== SUPPORT TICKETS =====================

export type SupportStatus = 'open' | 'pending' | 'resolved';
export type SupportPriority = 'high' | 'medium' | 'low';
export type SupportCategory = 'technical' | 'billing' | 'account' | 'other';

export interface SupportReply {
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  isStaff: boolean;
  at: string;
}

export interface SupportTicket {
  id: string;
  number: string;
  subject: string;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  /** Owner of the ticket — used to scope visibility per user. */
  userId: string;
  requesterName: string;
  companyId?: string;
  createdAt: string;
  updatedAt: string;
  replies: SupportReply[];
}
