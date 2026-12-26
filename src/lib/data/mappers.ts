// VIORA — Prisma <-> domain-type mappers
//
// Single place that converts Prisma model rows (DateTime objects, nullable
// fields) into the app's domain types from src/types (which use plain
// YYYY-MM-DD / ISO strings and optional fields). Keeping this here means the
// API routes stay thin and the front-end always receives the exact shapes the
// UI already expects from the Zustand store.

import { computeModuleAccess } from '@/lib/admin-roles';
import type {
  User,
  Property,
  Unit,
  ChannelLink,
  Booking,
  Task,
  TaskAuditEntry,
  TaskCategory,
  Transaction,
  SmartLock,
  AccessCode,
  AccessLog,
  Notification,
  Message,
  Payment,
  AutomationRule,
  AutomationAction,
  AutomationConditions,
  AutomationLog,
  AutomationLogActionDetail,
  Plan,
  Company,
  Subscription,
  SupportTicket,
  SupportReply,
  PropertyDocument,
  UnitDocument,
  CommissionRule,
  OwnerAccount,
  Transfer,
  Product,
  TrialExtensionRequest,
  ContactRequest,
  CompanyPartnership,
  ChannelConnectionRequest,
  Order,
  OrderItem,
} from '@/types';
import type {
  User as PUser,
  Property as PProperty,
  Unit as PUnit,
  ChannelLink as PChannelLink,
  Booking as PBooking,
  Task as PTask,
  TaskAudit as PTaskAudit,
  Transaction as PTransaction,
  SmartLock as PSmartLock,
  AccessCode as PAccessCode,
  AccessLog as PAccessLog,
  Notification as PNotification,
  Message as PMessage,
  Payment as PPayment,
  AutomationRule as PAutomationRule,
  AutomationLog as PAutomationLog,
  Plan as PPlan,
  Company as PCompany,
  Subscription as PSubscription,
  SupportTicket as PSupportTicket,
  SupportReply as PSupportReply,
  PropertyDocument as PPropertyDocument,
  UnitDocument as PUnitDocument,
  TaskCategory as PTaskCategory,
  CommissionRule as PCommissionRule,
  TrialExtensionRequest as PTrialExtensionRequest,
  ContactRequest as PContactRequest,
  CompanyPartnership as PCompanyPartnership,
  OwnerAccount as POwnerAccount,
  Transfer as PTransfer,
  Product as PProduct,
  ChannelConnectionRequest as PChannelConnectionRequest,
  Order as POrder,
  OrderItem as POrderItem,
} from '@prisma/client';

/** Format a DateTime as YYYY-MM-DD (the app stores plain dates as strings). */
export function dateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Format a DateTime as a full ISO string. */
export function iso(d: Date): string {
  return d.toISOString();
}

/**
 * `extra` carries display-only fields that aren't columns on `u` itself —
 * the tenant company's name and the worker's supervisor's name — attached
 * by the caller (see GET /api/users) after a couple of batched lookups. Shown instead of the manager's personal name
 * in assignment pickers.
 */
export function mapUser(
  u: PUser,
  extra?: { companyName?: string; supervisorName?: string },
): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    adminRole: (u.adminRole as User['adminRole']) ?? undefined,
    avatar: u.avatar ?? undefined,
    companyId: u.companyId ?? undefined,
    managedByCompanyId: u.managedByCompanyId ?? undefined,
    supervisorId: u.supervisorId ?? undefined,
    companyName: extra?.companyName,
    supervisorName: extra?.supervisorName,
    bankName: u.bankName ?? undefined,
    bankAccountHolder: u.bankAccountHolder ?? undefined,
    bankIban: u.bankIban ?? undefined,
    createdAt: dateStr(u.createdAt),
    isActive: u.isActive,
  };
}

/**
 * Attach a live `moduleAccess` snapshot (RBAC Phase 2) to a mapped user —
 * ONLY meaningful for the CALLER'S OWN identity at login/session-probe time,
 * so this is deliberately a separate step from mapUser() rather than baked
 * into it: mapUser() also renders every OTHER admin row in listings (e.g. the
 * /users page), where computing and shipping each one's live permission
 * slice would be wasted work with no client consumer.
 * Call sites: POST /api/auth/verify-otp, GET /api/auth/me,
 * POST /api/auth/impersonate — anywhere the response IS "who am I now".
 */
export function withModuleAccess(user: User): User {
  if (user.role !== 'admin' || !user.adminRole) return user;
  return { ...user, moduleAccess: computeModuleAccess(user.adminRole) };
}

export function mapProperty(p: PProperty): Property {
  return {
    id: p.id,
    name: p.name,
    nameAr: p.nameAr,
    address: p.address,
    city: p.city,
    type: p.type,
    ownerId: p.ownerId,
    operatorId: p.operatorId ?? undefined,
    companyId: p.companyId ?? undefined,
    ownerSelfRegistered: p.ownerSelfRegistered,
    totalUnits: p.totalUnits,
    images: p.images ?? [],
    createdAt: dateStr(p.createdAt),
  };
}

export function mapPropertyDocument(d: PPropertyDocument): PropertyDocument {
  return {
    id: d.id,
    title: d.title,
    notes: d.notes ?? undefined,
    category: (d.category as PropertyDocument['category']) ?? 'other',
    fileData: d.fileData,
    fileName: d.fileName,
    fileSize: d.fileSize,
    fileType: d.fileType,
    propertyId: d.propertyId,
    companyId: d.companyId ?? undefined,
    uploadedBy: d.uploadedBy ?? undefined,
    uploaderName: d.uploaderName ?? undefined,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
  };
}

export function mapChannelLink(c: PChannelLink): ChannelLink {
  return {
    id: c.id,
    platform: c.platform,
    icalUrl: c.icalUrl,
    enabled: c.enabled,
    lastSyncedAt: c.lastSyncedAt ? iso(c.lastSyncedAt) : undefined,
    lastSyncStatus: c.lastSyncStatus,
    lastSyncMessage: c.lastSyncMessage ?? undefined,
    lastImportedCount: c.lastImportedCount ?? undefined,
    syncDirection: c.syncDirection,
    lastPushedAt: c.lastPushedAt ? iso(c.lastPushedAt) : undefined,
    lastPushStatus: c.lastPushStatus,
    lastPushMessage: c.lastPushMessage ?? undefined,
    lastExportedCount: c.lastExportedCount ?? undefined,
    priceSyncEnabled: c.priceSyncEnabled ?? undefined,
    lastPushedRate: c.lastPushedRate ?? undefined,
    lastRateSyncedAt: c.lastRateSyncedAt ? iso(c.lastRateSyncedAt) : undefined,
    webhookSecret: c.webhookSecret ?? undefined,
    externalListingId: c.externalListingId ?? undefined,
  };
}

export function mapUnit(
  u: PUnit & { channelLinks?: PChannelLink[] },
  extra?: { ownerName?: string; ownerPhone?: string; companyName?: string },
): Unit {
  return {
    id: u.id,
    propertyId: u.propertyId,
    unitNumber: u.unitNumber,
    floor: u.floor,
    bedrooms: u.bedrooms,
    bathrooms: u.bathrooms,
    status: u.status,
    smartLockId: u.smartLockId ?? undefined,
    pricePerNight: u.pricePerNight,
    images: u.images ?? [],
    accessInstructions: u.accessInstructions ?? undefined,
    defaultCheckIn: u.defaultCheckIn ?? undefined,
    defaultCheckOut: u.defaultCheckOut ?? undefined,
    channelLinks: u.channelLinks ? u.channelLinks.map(mapChannelLink) : undefined,
    ownerName: extra?.ownerName,
    ownerPhone: extra?.ownerPhone,
    companyName: extra?.companyName,
  };
}

export function mapUnitDocument(d: PUnitDocument): UnitDocument {
  return {
    id: d.id,
    title: d.title,
    notes: d.notes ?? undefined,
    category: (d.category as UnitDocument['category']) ?? 'other',
    fileData: d.fileData,
    fileName: d.fileName,
    fileSize: d.fileSize,
    fileType: d.fileType,
    unitId: d.unitId,
    companyId: d.companyId ?? undefined,
    uploadedBy: d.uploadedBy ?? undefined,
    uploaderName: d.uploaderName ?? undefined,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
  };
}

export function mapBooking(b: PBooking): Booking {
  return {
    id: b.id,
    unitId: b.unitId,
    propertyId: b.propertyId,
    ownerId: b.ownerId,
    operatorId: b.operatorId,
    guestName: b.guestName,
    guestPhone: b.guestPhone,
    guestEmail: b.guestEmail ?? undefined,
    source: b.source,
    status: b.status,
    checkIn: dateStr(b.checkIn),
    checkOut: dateStr(b.checkOut),
    totalAmount: b.totalAmount,
    commission: b.commission,
    nightsCount: b.nightsCount,
    guestsCount: b.guestsCount,
    notes: b.notes ?? undefined,
    smartLockCode: b.smartLockCode ?? undefined,
    externalUid: b.externalUid ?? undefined,
    cancelReason: b.cancelReason ?? undefined,
    cancelledAt: b.cancelledAt ? iso(b.cancelledAt) : undefined,
    createdAt: dateStr(b.createdAt),
  };
}

export function mapTaskAudit(a: PTaskAudit): TaskAuditEntry {
  return {
    id: a.id,
    action: a.action,
    fromStatus: a.fromStatus ?? undefined,
    toStatus: a.toStatus,
    actorId: a.actorId,
    actorName: a.actorName,
    actorRole: a.actorRole,
    at: iso(a.at),
    note: a.note ?? undefined,
  };
}

export function mapTask(t: PTask & { auditLog?: PTaskAudit[] }): Task {
  return {
    id: t.id,
    type: t.type,
    unitId: t.unitId,
    propertyId: t.propertyId,
    bookingId: t.bookingId ?? undefined,
    relatedTaskId: t.relatedTaskId ?? undefined,
    status: t.status,
    priority: t.priority,
    title: t.title,
    description: t.description ?? undefined,
    assignedTo: t.assignedTo ?? undefined,
    assignedCompany: t.assignedCompany ?? undefined,
    companyId: t.companyId ?? undefined,
    assigneeCompanyId: t.assigneeCompanyId ?? undefined,
    photoReport: t.photoReport ?? [],
    photoBefore: t.photoBefore ?? [],
    photoAfter: t.photoAfter ?? [],
    scheduledDate: dateStr(t.scheduledDate),
    startTime: t.startTime ? iso(t.startTime) : undefined,
    endTime: t.endTime ? iso(t.endTime) : undefined,
    recurrence:
      t.recurrence && typeof t.recurrence === 'object'
        ? (t.recurrence as unknown as Task['recurrence'])
        : undefined,
    completedAt: t.completedAt ? iso(t.completedAt) : undefined,
    approvedBy: t.approvedBy ?? undefined,
    approvedAt: t.approvedAt ? iso(t.approvedAt) : undefined,
    notes: t.notes ?? undefined,
    createdAt: dateStr(t.createdAt),
    createdBy: t.createdBy,
    auditLog: t.auditLog ? t.auditLog.map(mapTaskAudit) : undefined,
    checklist: Array.isArray(t.checklist)
      ? (t.checklist as unknown as Task['checklist'])
      : [],
    faultType: t.faultType ?? undefined,
    technicianNotes: t.technicianNotes ?? undefined,
    spareParts: t.spareParts ?? [],
    cost: t.cost ?? undefined,
  };
}

export function mapTaskCategory(c: PTaskCategory): TaskCategory {
  return {
    id: c.id,
    key: c.key,
    labelAr: c.labelAr,
    color: c.color,
    createdAt: iso(c.createdAt),
  };
}

export function mapProduct(p: PProduct): Product {
  return {
    id: p.id,
    nameAr: p.nameAr,
    category: p.category,
    price: p.price,
    unit: p.unit,
    description: p.description,
    emoji: p.emoji ?? undefined,
    image: p.image ?? undefined,
    createdAt: iso(p.createdAt),
  };
}

export function mapOrderItem(i: POrderItem): OrderItem {
  return {
    id: i.id,
    productId: i.productId ?? undefined,
    nameAr: i.nameAr,
    price: i.price,
    unit: i.unit,
    quantity: i.quantity,
  };
}

export function mapOrder(
  o: POrder & {
    items: POrderItem[];
    requestedBy?: { name: string } | null;
    respondedBy?: { name: string } | null;
  },
  extra?: { companyName?: string },
): Order {
  return {
    id: o.id,
    status: o.status,
    companyId: o.companyId,
    requestedById: o.requestedById,
    respondedById: o.respondedById ?? undefined,
    respondedAt: o.respondedAt ? iso(o.respondedAt) : undefined,
    note: o.note ?? undefined,
    totalAmount: o.totalAmount,
    items: o.items.map(mapOrderItem),
    createdAt: iso(o.createdAt),
    updatedAt: iso(o.updatedAt),
    requesterName: o.requestedBy?.name,
    responderName: o.respondedBy?.name,
    companyName: extra?.companyName,
  };
}

export function mapTransaction(t: PTransaction): Transaction {
  return {
    id: t.id,
    bookingId: t.bookingId ?? undefined,
    propertyId: t.propertyId ?? undefined,
    unitId: t.unitId ?? undefined,
    ownerId: t.ownerId ?? undefined,
    companyId: t.companyId ?? undefined,
    type: t.type,
    amount: t.amount,
    description: t.description,
    category: t.category,
    date: dateStr(t.date),
    createdAt: dateStr(t.createdAt),
    notes: t.notes ?? undefined,
    reversesId: t.reversesId ?? undefined,
    adminFee: t.adminFee ?? 0,
    adminFeeRate: t.adminFeeRate ?? undefined,
    adminFeeMode: t.adminFeeMode ?? undefined,
    counterpartyType: t.counterpartyType ?? undefined,
    counterpartyId: t.counterpartyId ?? undefined,
    counterpartyName: t.counterpartyName ?? undefined,
    direction: t.direction ?? undefined,
    sourcePaymentId: t.sourcePaymentId ?? undefined,
  };
}

export function mapTransfer(t: PTransfer): Transfer {
  return {
    id: t.id,
    type: t.type,
    status: t.status,
    amount: t.amount,
    currency: t.currency,
    fromAccount: t.fromAccount,
    toAccount: t.toAccount,
    ownerId: t.ownerId ?? undefined,
    companyId: t.companyId ?? undefined,
    reference: t.reference ?? undefined,
    description: t.description,
    notes: t.notes ?? undefined,
    ledgerTxIds: t.ledgerTxIds ?? [],
    createdBy: t.createdBy ?? undefined,
    createdAt: dateStr(t.createdAt),
    updatedAt: dateStr(t.updatedAt),
    executedAt: t.executedAt ? dateStr(t.executedAt) : undefined,
    grossAmount: t.grossAmount ?? undefined,
    adminFee: t.adminFee ?? 0,
  };
}

export function mapCommissionRule(r: PCommissionRule): CommissionRule {
  return {
    id: r.id,
    name: r.name,
    basis: r.basis,
    rate: r.rate,
    flatAmount: r.flatAmount,
    ownerId: r.ownerId ?? undefined,
    propertyId: r.propertyId ?? undefined,
    source: r.source ?? undefined,
    priority: r.priority,
    isActive: r.isActive,
    companyId: r.companyId ?? undefined,
    createdAt: iso(r.createdAt),
  };
}

export function mapOwnerAccount(a: POwnerAccount): OwnerAccount {
  return {
    id: a.id,
    ownerId: a.ownerId,
    bookingId: a.bookingId,
    propertyId: a.propertyId,
    grossAmount: a.grossAmount,
    commission: a.commission,
    expenses: a.expenses,
    netPayable: a.netPayable,
    ruleId: a.ruleId ?? undefined,
    paidOut: a.paidOut,
    paidAt: a.paidAt ? iso(a.paidAt) : undefined,
    companyId: a.companyId ?? undefined,
    createdAt: iso(a.createdAt),
  };
}

export function mapAccessCode(c: PAccessCode): AccessCode {
  return {
    id: c.id,
    code: c.code,
    label: c.label,
    type: c.type,
    status: c.status,
    validFrom: iso(c.validFrom),
    validTo: iso(c.validTo),
    lockId: c.lockId,
    bookingId: c.bookingId ?? undefined,
    issuedTo: c.issuedTo ?? undefined,
    createdAt: iso(c.createdAt),
    revokedAt: c.revokedAt ? iso(c.revokedAt) : undefined,
    externalCodeId: c.externalCodeId ?? undefined,
  };
}

export function mapSmartLock(
  l: PSmartLock & { accessCodes?: PAccessCode[] },
): SmartLock {
  return {
    id: l.id,
    name: l.name,
    provider: l.provider,
    externalId: l.externalId ?? undefined,
    status: l.status,
    battery: l.battery,
    lastSeenAt: l.lastSeenAt ? iso(l.lastSeenAt) : undefined,
    unitId: l.unitId,
    createdAt: iso(l.createdAt),
    accessCodes: l.accessCodes ? l.accessCodes.map(mapAccessCode) : undefined,
  };
}

export function mapAccessLog(a: PAccessLog): AccessLog {
  return {
    id: a.id,
    event: a.event,
    actorName: a.actorName ?? undefined,
    codeUsed: a.codeUsed ?? undefined,
    note: a.note ?? undefined,
    at: iso(a.at),
    lockId: a.lockId,
  };
}

export function mapNotification(n: PNotification): Notification {
  return {
    id: n.id,
    userId: n.userId ?? undefined,
    type: n.type,
    title: n.title,
    titleAr: n.titleAr,
    message: n.message,
    messageAr: n.messageAr,
    isRead: n.isRead,
    actionUrl: n.actionUrl ?? undefined,
    createdAt: iso(n.createdAt),
  };
}

export function mapMessage(m: PMessage): Message {
  return {
    id: m.id,
    channel: m.channel,
    status: m.status,
    to: m.to,
    subject: m.subject ?? undefined,
    body: m.body,
    providerId: m.providerId ?? undefined,
    provider: m.provider,
    error: m.error ?? undefined,
    bookingId: m.bookingId ?? undefined,
    createdAt: iso(m.createdAt),
  };
}

export function mapPayment(p: PPayment): Payment {
  return {
    id: p.id,
    amount: p.amount,
    currency: p.currency,
    description: p.description,
    status: p.status,
    type: p.type,
    url: p.url ?? undefined,
    providerId: p.providerId ?? undefined,
    provider: p.provider,
    method: p.method ?? undefined,
    paidAt: p.paidAt ? iso(p.paidAt) : undefined,
    expiresAt: p.expiresAt ? iso(p.expiresAt) : undefined,
    createdBy: p.createdBy ?? undefined,
    createdName: p.createdName ?? undefined,
    bookingId: p.bookingId ?? undefined,
    companyId: p.companyId ?? undefined,
    subscriptionId: p.subscriptionId ?? undefined,
    createdAt: iso(p.createdAt),
  };
}

export function mapSubscription(
  s: PSubscription & { plan?: PPlan | null },
): Subscription {
  return {
    id: s.id,
    companyId: s.companyId,
    planId: s.planId,
    status: s.status,
    trialEndsAt: s.trialEndsAt ? iso(s.trialEndsAt) : undefined,
    currentPeriodStart: iso(s.currentPeriodStart),
    currentPeriodEnd: iso(s.currentPeriodEnd),
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    canceledAt: s.canceledAt ? iso(s.canceledAt) : undefined,
    failedAttempts: s.failedAttempts,
    cardBrand: s.cardBrand ?? undefined,
    cardLast4: s.cardLast4 ?? undefined,
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt),
    planName: s.plan?.name ?? undefined,
    planPriceMinor: s.plan?.priceMinor ?? undefined,
    planCurrency: s.plan?.currency ?? undefined,
  };
}

export function mapAutomationRule(r: PAutomationRule): AutomationRule {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? undefined,
    trigger: r.trigger,
    enabled: r.enabled,
    isSystem: r.isSystem,
    offsetHours: r.offsetHours ?? undefined,
    actions: (Array.isArray(r.actions) ? r.actions : []) as unknown as AutomationAction[],
    conditions: (r.conditions && typeof r.conditions === 'object'
      ? r.conditions
      : {}) as unknown as AutomationConditions,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}

export function mapAutomationLog(l: PAutomationLog): AutomationLog {
  return {
    id: l.id,
    ruleId: l.ruleId,
    ruleName: l.ruleName,
    trigger: l.trigger,
    success: l.success,
    summary: l.summary,
    bookingId: l.bookingId ?? undefined,
    detail: (Array.isArray(l.detail) ? l.detail : []) as unknown as AutomationLogActionDetail[],
    createdAt: iso(l.createdAt),
  };
}

export function mapPlan(p: PPlan): Plan {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description ?? undefined,
    priceMinor: p.priceMinor,
    isCustomPrice: p.isCustomPrice,
    currency: p.currency,
    period: p.period,
    audience: p.audience,
    features: p.features,
    maxUnits: p.maxUnits,
    maxUsers: p.maxUsers,
    highlighted: p.highlighted,
    visible: p.visible,
    sortOrder: p.sortOrder,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

export function mapCompany(c: PCompany): Company {
  return {
    id: c.id,
    name: c.name,
    type: c.type,
    status: c.status,
    contactName: c.contactName,
    contactEmail: c.contactEmail,
    contactPhone: c.contactPhone,
    crNumber: c.crNumber ?? undefined,
    vatNumber: c.vatNumber ?? undefined,
    planId: c.planId ?? undefined,
    approvedAt: c.approvedAt ? iso(c.approvedAt) : undefined,
    activatedAt: c.activatedAt ? iso(c.activatedAt) : undefined,
    paymentId: c.paymentId ?? undefined,
    adminNote: c.adminNote ?? undefined,
    unitLimitOverride: c.unitLimitOverride ?? undefined,
    ownerUserId: c.ownerUserId ?? undefined,
    trialEndsAt: c.trialEndsAt ? iso(c.trialEndsAt) : undefined,
    suspensionReason: c.suspensionReason ?? undefined,
    adminFeeRate: c.adminFeeRate ?? undefined,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
  };
}

export function mapTrialExtensionRequest(
  r: PTrialExtensionRequest & { company?: { name: string } | null; requestedBy?: { name: string } | null },
): TrialExtensionRequest {
  return {
    id: r.id,
    companyId: r.companyId,
    status: r.status,
    daysRequested: r.daysRequested,
    requestedById: r.requestedById,
    reviewedById: r.reviewedById ?? undefined,
    reviewedAt: r.reviewedAt ? iso(r.reviewedAt) : undefined,
    adminNote: r.adminNote ?? undefined,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    companyName: r.company?.name,
    requesterName: r.requestedBy?.name,
  };
}

/**
 * `operatorCompanyId`/`executorCompanyId` are plain columns (no Prisma
 * relation — see the schema comment), so their display names are resolved the
 * same way `mapUnit`'s companyName is: batched lookups the caller attaches via
 * `extra` after the main query, not an `include`.
 */
export function mapCompanyPartnership(
  r: PCompanyPartnership & {
    requestedBy?: { name: string } | null;
    respondedBy?: { name: string } | null;
  },
  extra?: { operatorCompanyName?: string; executorCompanyName?: string },
): CompanyPartnership {
  return {
    id: r.id,
    status: r.status,
    operatorCompanyId: r.operatorCompanyId,
    executorCompanyId: r.executorCompanyId,
    executorType: r.executorType,
    requestedById: r.requestedById,
    respondedById: r.respondedById ?? undefined,
    respondedAt: r.respondedAt ? iso(r.respondedAt) : undefined,
    note: r.note ?? undefined,
    backfilled: r.backfilled,
    autoCreated: r.autoCreated,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    operatorCompanyName: extra?.operatorCompanyName,
    executorCompanyName: extra?.executorCompanyName,
    requesterName: r.requestedBy?.name,
    responderName: r.respondedBy?.name,
  };
}

/**
 * A channel connection request for the UI.
 *
 * `settings` NEVER leaves the server as typed: password-typed values are sealed
 * in the DB and the caller passes the already-masked object here, along with the
 * key list, so the admin console can show "•••• 1234" and mark which fields are
 * hidden without the mapper needing the encryption key.
 */
export function mapChannelConnectionRequest(
  r: PChannelConnectionRequest & {
    property?: { nameAr: string; name: string; channexPropertyId: string | null; _count?: { units: number } } | null;
    requestedBy?: { name: string } | null;
    reviewedBy?: { name: string } | null;
  },
  extra?: { settings: Record<string, string>; maskedKeys: string[]; companyName?: string },
): ChannelConnectionRequest {
  return {
    id: r.id,
    status: r.status,
    channelCode: r.channelCode,
    channelTitle: r.channelTitle,
    oauth: r.oauth,
    settings: extra?.settings ?? {},
    maskedKeys: extra?.maskedKeys ?? r.secretKeys,
    channexChannelId: r.channexChannelId ?? undefined,
    authUrl: r.authUrl ?? undefined,
    authUrlExpiresAt: r.authUrlExpiresAt ? iso(r.authUrlExpiresAt) : undefined,
    adminNote: r.adminNote ?? undefined,
    error: r.error ?? undefined,
    propertyId: r.propertyId,
    companyId: r.companyId ?? undefined,
    requestedById: r.requestedById,
    reviewedById: r.reviewedById ?? undefined,
    reviewedAt: r.reviewedAt ? iso(r.reviewedAt) : undefined,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    propertyName: r.property ? r.property.nameAr || r.property.name : undefined,
    companyName: extra?.companyName,
    requesterName: r.requestedBy?.name,
    reviewerName: r.reviewedBy?.name,
    unitCount: r.property?._count?.units,
    channexPropertyId: r.property?.channexPropertyId ?? undefined,
  };
}

export function mapContactRequest(r: PContactRequest): ContactRequest {
  return {
    id: r.id,
    companyName: r.companyName,
    fullName: r.fullName,
    email: r.email,
    phone: r.phone,
    contactedAt: r.contactedAt ? iso(r.contactedAt) : undefined,
    contactedById: r.contactedById ?? undefined,
    createdAt: iso(r.createdAt),
  };
}

export function mapSupportReply(r: PSupportReply): SupportReply {
  return {
    id: r.id,
    text: r.text,
    authorId: r.authorId,
    authorName: r.authorName,
    isStaff: r.isStaff,
    at: iso(r.at),
  };
}

export function mapSupportTicket(
  t: PSupportTicket & { replies?: PSupportReply[] },
): SupportTicket {
  return {
    id: t.id,
    number: t.number,
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    userId: t.userId,
    requesterName: t.requesterName,
    companyId: t.companyId ?? undefined,
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
    replies: (t.replies ?? []).map(mapSupportReply),
  };
}

