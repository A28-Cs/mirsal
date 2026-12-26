/**
 * VIORA database seed.
 *
 * Ports the in-repo mock data (src/lib/mock-data.ts) into PostgreSQL. The
 * original string IDs (u1, p1, unit1, ...) are preserved so every foreign key
 * lines up exactly as it did in the mock store. Safe to re-run: it clears the
 * relevant tables first (in FK-safe order) before inserting.
 */
import { PrismaClient, Prisma } from '@prisma/client';
import {
  mockUsers,
  mockProperties,
  mockUnits,
  mockBookings,
  mockTasks,
  mockTransactions,
} from '../src/lib/mock-data';

const prisma = new PrismaClient();

/** Money in the mock is in SAR with occasional decimals; the schema stores Int. */
const money = (n: number) => Math.round(n);
const date = (s: string) => new Date(s);
/** A timestamp `m` minutes in the past (used for realistic relative times). */
const mins = (m: number) => new Date(Date.now() - m * 60000);

async function main() {
  console.log('🌱 Seeding VIORA database...');

  // 1) Clear existing data in FK-safe order (children first).
  await prisma.product.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.message.deleteMany();
  await prisma.accessLog.deleteMany();
  await prisma.accessCode.deleteMany();
  await prisma.smartLock.deleteMany();
  await prisma.taskAudit.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.task.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.channelLink.deleteMany();
  await prisma.unitDocument.deleteMany();
  await prisma.unit.deleteMany();
  await prisma.propertyDocument.deleteMany();
  await prisma.property.deleteMany();
  await prisma.session.deleteMany();
  await prisma.otpCode.deleteMany();
  // Support tickets/replies reference users, so they MUST be cleared before the
  // users are deleted (otherwise support_replies_authorId_fkey is violated).
  await prisma.supportReply.deleteMany();
  await prisma.supportTicket.deleteMany();
  await prisma.user.deleteMany();
  console.log('  ✓ cleared existing rows');

  // 2) Users
  for (const u of mockUsers) {
    await prisma.user.create({
      data: {
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        avatar: u.avatar,
        companyId: u.companyId,
        isActive: u.isActive,
        createdAt: date(u.createdAt),
      },
    });
  }
  console.log(`  ✓ ${mockUsers.length} users`);

  // 3) Properties
  for (const p of mockProperties) {
    await prisma.property.create({
      data: {
        id: p.id,
        name: p.name,
        nameAr: p.nameAr,
        address: p.address,
        city: p.city,
        type: p.type,
        totalUnits: p.totalUnits,
        ownerId: p.ownerId,
        operatorId: p.operatorId,
        // Tenant key: the operating company that owns this property. Units
        // inherit visibility from their parent property's companyId.
        companyId: p.companyId ?? null,
        images: p.images ?? [],
        createdAt: date(p.createdAt),
      },
    });
  }
  console.log(`  ✓ ${mockProperties.length} properties`);

  // 3b) Property documents — property-scoped paperwork (deeds, permits,
  // insurance, inspection reports). This is deliberately SEPARATE from the
  // owner-scoped contracts archive. companyId is copied from the parent
  // property so tenant isolation matches propertyWhere(scope).
  //
  // A minimal valid single-page PDF, inlined as a base64 data-URL — mirrors the
  // production persistence convention (files stored inline, no blob store).
  const SAMPLE_PDF =
    'data:application/pdf;base64,JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCAyMDAgMjAwXT4+CmVuZG9iagp4cmVmCjAgNAowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCnRyYWlsZXIKPDwvU2l6ZSA0L1Jvb3QgMSAwIFI+PgpzdGFydHhyZWYKMTk3CiUlRU9G';

  const propertyById = new Map(mockProperties.map((p) => [p.id, p]));
  const documentSeeds = [
    { id: 'pdoc1', propertyId: 'p1', title: 'صك ملكية العقار', category: 'deed',       notes: 'صك إلكتروني موثّق من كتابة العدل', fileName: 'deed-p1.pdf' },
    { id: 'pdoc2', propertyId: 'p1', title: 'رخصة تشغيل الوحدات السكنية', category: 'permit', notes: 'صادرة عن هيئة السياحة', fileName: 'permit-p1.pdf' },
    { id: 'pdoc3', propertyId: 'p1', title: 'وثيقة تأمين ضد الحريق', category: 'insurance', notes: null, fileName: 'insurance-p1.pdf' },
    { id: 'pdoc4', propertyId: 'p4', title: 'تقرير الفحص الفني السنوي', category: 'inspection', notes: 'فحص المصاعد والسلامة', fileName: 'inspection-p4.pdf' },
    { id: 'pdoc5', propertyId: 'p4', title: 'المخطط المعماري للدور الأرضي', category: 'floor_plan', notes: null, fileName: 'floorplan-p4.pdf' },
  ] as const;
  for (const d of documentSeeds) {
    const parent = propertyById.get(d.propertyId);
    await prisma.propertyDocument.create({
      data: {
        id: d.id,
        title: d.title,
        notes: d.notes,
        category: d.category,
        fileData: SAMPLE_PDF,
        fileName: d.fileName,
        fileSize: 197,
        fileType: 'application/pdf',
        propertyId: d.propertyId,
        companyId: parent?.companyId ?? null,
        uploadedBy: parent?.operatorId ?? null,
        uploaderName: 'النظام',
      },
    });
  }
  console.log(`  ✓ ${documentSeeds.length} property documents`);

  // 4) Units
  for (const u of mockUnits) {
    await prisma.unit.create({
      data: {
        id: u.id,
        propertyId: u.propertyId,
        unitNumber: u.unitNumber,
        floor: u.floor,
        bedrooms: u.bedrooms,
        bathrooms: u.bathrooms,
        status: u.status,
        smartLockId: u.smartLockId,
        pricePerNight: money(u.pricePerNight),
        images: u.images ?? [],
        ...(u.accessInstructions ? { accessInstructions: u.accessInstructions } : {}),
        ...(u.defaultCheckIn ? { defaultCheckIn: u.defaultCheckIn } : {}),
        ...(u.defaultCheckOut ? { defaultCheckOut: u.defaultCheckOut } : {}),
      },
    });
  }
  console.log(`  ✓ ${mockUnits.length} units`);

  // 4a) Unit documents — unit-scoped paperwork (inventory, manuals, inspection).
  // companyId copied from the parent property for tenant isolation.
  const unitCompanyById = new Map(
    mockUnits.map((u) => [u.id, propertyById.get(u.propertyId)?.companyId ?? null]),
  );
  const unitDocumentSeeds = [
    { id: 'udoc1', unitId: 'unit1',  title: 'قائمة جرد أثاث الوحدة', category: 'inventory', notes: 'محدّثة بتاريخ الاستلام', fileName: 'inventory-unit1.pdf' },
    { id: 'udoc2', unitId: 'unit1',  title: 'دليل تشغيل المكيّف والغسالة', category: 'manual', notes: null, fileName: 'manual-unit1.pdf' },
    { id: 'udoc3', unitId: 'unit12', title: 'تقرير فحص السلامة', category: 'inspection', notes: 'فحص أجهزة إنذار الحريق', fileName: 'inspection-unit12.pdf' },
  ] as const;
  for (const d of unitDocumentSeeds) {
    await prisma.unitDocument.create({
      data: {
        id: d.id,
        title: d.title,
        notes: d.notes,
        category: d.category,
        fileData: SAMPLE_PDF,
        fileName: d.fileName,
        fileSize: 197,
        fileType: 'application/pdf',
        unitId: d.unitId,
        companyId: unitCompanyById.get(d.unitId) ?? null,
        uploadedBy: 'u2',
        uploaderName: 'النظام',
      },
    });
  }
  console.log(`  ✓ ${unitDocumentSeeds.length} unit documents`);

  // 4b) Channel links for a subset of the c2 units (property p4) so the Units
  // dashboard shows a realistic mix of "connected" vs "not connected" units.
  // unit12, unit16 and unit19 get links; the rest of p4's units stay unlinked.
  const channelLinkSeeds = [
    { unitId: 'unit12', platform: 'airbnb' as const,     icalUrl: 'https://www.airbnb.com/calendar/ical/unit12.ics',     enabled: true,  lastSyncStatus: 'success' as const, lastSyncedAt: mins(120) },
    { unitId: 'unit16', platform: 'booking_com' as const, icalUrl: 'https://ical.booking.com/v1/export?unit=unit16',      enabled: true,  lastSyncStatus: 'success' as const, lastSyncedAt: mins(240) },
    { unitId: 'unit16', platform: 'agoda' as const,       icalUrl: 'https://ical.agoda.com/export/unit16.ics',            enabled: true,  lastSyncStatus: 'never' as const },
    { unitId: 'unit19', platform: 'expedia' as const,     icalUrl: 'https://ical.expedia.com/export/unit19.ics',          enabled: false, lastSyncStatus: 'error' as const,   lastSyncMessage: 'انتهت صلاحية الرابط' },
  ];
  for (const c of channelLinkSeeds) {
    await prisma.channelLink.create({
      data: {
        unitId: c.unitId,
        platform: c.platform,
        icalUrl: c.icalUrl,
        enabled: c.enabled,
        lastSyncStatus: c.lastSyncStatus,
        lastSyncedAt: 'lastSyncedAt' in c ? c.lastSyncedAt : null,
        lastSyncMessage: 'lastSyncMessage' in c ? c.lastSyncMessage : null,
      },
    });
  }
  console.log(`  ✓ ${channelLinkSeeds.length} channel links (c2 units)`);

  // 5) Bookings
  for (const b of mockBookings) {
    await prisma.booking.create({
      data: {
        id: b.id,
        unitId: b.unitId,
        propertyId: b.propertyId,
        ownerId: b.ownerId,
        operatorId: b.operatorId,
        guestName: b.guestName,
        guestPhone: b.guestPhone,
        guestEmail: b.guestEmail,
        source: b.source,
        status: b.status,
        checkIn: date(b.checkIn),
        checkOut: date(b.checkOut),
        totalAmount: money(b.totalAmount),
        commission: money(b.commission),
        notes: b.notes,
        smartLockCode: b.smartLockCode,
        createdAt: date(b.createdAt),
      },
    });
  }
  console.log(`  ✓ ${mockBookings.length} bookings`);

  // 6) Tasks (+ nested audit trail)
  for (const t of mockTasks) {
    await prisma.task.create({
      data: {
        id: t.id,
        type: t.type,
        unitId: t.unitId,
        propertyId: t.propertyId,
        bookingId: t.bookingId,
        status: t.status,
        priority: t.priority,
        title: t.title,
        description: t.description,
        photoReport: t.photoReport ?? [],
        photoBefore: t.photoBefore ?? [],
        photoAfter: t.photoAfter ?? [],
        assignedTo: t.assignedTo,
        assignedCompany: t.assignedCompany,
        scheduledDate: date(t.scheduledDate),
        completedAt: t.completedAt ? date(t.completedAt) : undefined,
        approvedBy: t.approvedBy,
        approvedAt: t.approvedAt ? date(t.approvedAt) : undefined,
        notes: t.notes,
        createdBy: t.createdBy,
        createdAt: date(t.createdAt),
        faultType: t.faultType,
        technicianNotes: t.technicianNotes,
        spareParts: t.spareParts ?? [],
        cost: t.cost != null ? money(t.cost) : undefined,
        auditLog: {
          // Explicitly typed as the "unchecked" create input so the actor is
          // linked by scalar `actorId` (no nested `actor` relation required).
          create: (t.auditLog ?? []).map((a): Prisma.TaskAuditUncheckedCreateWithoutTaskInput => ({
            id: a.id,
            action: a.action,
            fromStatus: a.fromStatus,
            toStatus: a.toStatus,
            actorId: a.actorId,
            actorName: a.actorName,
            actorRole: a.actorRole,
            note: a.note,
            at: date(a.at),
          })),
        },
      },
    });
  }
  const auditCount = mockTasks.reduce((n, t) => n + (t.auditLog?.length ?? 0), 0);
  console.log(`  ✓ ${mockTasks.length} tasks (${auditCount} audit entries)`);

  // 7) Transactions
  for (const tr of mockTransactions) {
    await prisma.transaction.create({
      data: {
        id: tr.id,
        bookingId: tr.bookingId,
        propertyId: tr.propertyId,
        unitId: tr.unitId,
        ownerId: tr.ownerId,
        type: tr.type,
        amount: money(tr.amount),
        description: tr.description,
        category: tr.category,
        date: date(tr.date),
        createdAt: date(tr.createdAt),
      },
    });
  }
  console.log(`  ✓ ${mockTransactions.length} transactions`);

  // 8) Smart locks — one mock lock per unit that has a smartLockId.
  const lockedUnits = mockUnits.filter((u) => u.smartLockId);
  const unitToLockId = new Map<string, string>();
  for (const u of lockedUnits) {
    // Give the locks a little variety so the UI shows different battery/status.
    const battery = 100 - (parseInt(u.id.replace(/\D/g, ''), 10) % 5) * 12;
    const status = battery < 25 ? 'low_battery' : 'online';
    const lock = await prisma.smartLock.create({
      data: {
        id: `lock-${u.id}`,
        name: `قفل الوحدة ${u.unitNumber}`,
        provider: 'mock',
        status,
        battery,
        lastSeenAt: new Date(),
        unitId: u.id,
      },
    });
    unitToLockId.set(u.id, lock.id);
  }
  console.log(`  ✓ ${lockedUnits.length} smart locks`);

  // 9) Guest access codes — for bookings on units that have a lock & a code.
  let codeCount = 0;
  let logCount = 0;
  for (const b of mockBookings) {
    const lockId = unitToLockId.get(b.unitId);
    if (!lockId || !b.smartLockCode) continue;
    const validFrom = date(b.checkIn);
    const validTo = date(b.checkOut);
    const now = new Date();
    const status =
      b.status === 'cancelled'
        ? 'revoked'
        : validTo < now
          ? 'expired'
          : validFrom > now
            ? 'scheduled'
            : 'active';
    await prisma.accessCode.create({
      data: {
        id: `ac-${b.id}`,
        code: b.smartLockCode,
        label: `ضيف: ${b.guestName}`,
        type: 'guest',
        status,
        validFrom,
        validTo,
        lockId,
        bookingId: b.id,
        revokedAt: status === 'revoked' ? now : undefined,
      },
    });
    codeCount++;

    // A couple of simulated access events for checked-in guests.
    if (b.status === 'checked_in') {
      await prisma.accessLog.create({
        data: {
          event: 'unlock',
          actorName: b.guestName,
          codeUsed: b.smartLockCode,
          note: 'دخول الضيف',
          lockId,
          at: validFrom,
        },
      });
      logCount++;
    }
  }
  console.log(`  ✓ ${codeCount} access codes, ${logCount} access logs`);

  // 10) Sample notifications. Scoped to a company like every real one: a
  // broadcast reaches one operating company's staff (plus the owner of the
  // named property), never every tenant on the platform. Seeding them
  // unscoped would leave them defaulting to `audience: 'platform'`, where
  // only an admin would see them and the demo operator's bell would be empty.
  const demoNotificationScope = {
    audience: 'company',
    companyId: mockProperties[0]?.companyId ?? null,
    propertyId: mockProperties[0]?.id ?? null,
  };
  await prisma.notification.createMany({
    data: [
      {
        ...demoNotificationScope,
        type: 'booking_new',
        title: 'New booking',
        titleAr: 'حجز جديد',
        message: 'A new booking was created.',
        messageAr: 'تم إنشاء حجز جديد في النظام.',
        actionUrl: '/bookings',
        isRead: false,
      },
      {
        ...demoNotificationScope,
        type: 'maintenance_urgent',
        title: 'Urgent maintenance',
        titleAr: 'صيانة عاجلة',
        message: 'Urgent maintenance required.',
        messageAr: 'هناك طلب صيانة عاجل بحاجة إلى متابعة.',
        actionUrl: '/tasks',
        isRead: false,
      },
      {
        ...demoNotificationScope,
        type: 'lock_low_battery',
        title: 'Lock battery low',
        titleAr: 'بطارية القفل منخفضة',
        message: 'A smart lock battery is low.',
        messageAr: 'بطارية أحد الأقفال الذكية منخفضة ويُنصح بالاستبدال.',
        actionUrl: '/locks',
        isRead: true,
      },
    ],
  });
  console.log('  ✓ 3 sample notifications');

  // ---- Support tickets (per-user) ----
  // A few demo tickets owned by different users so the support screen is
  // populated and the per-user scoping is demonstrable: a normal user sees only
  // their own, while an admin (support team) sees them all.
  await prisma.supportReply.deleteMany({ where: { ticket: { number: { startsWith: 'SUP-DEMO-' } } } });
  await prisma.supportTicket.deleteMany({ where: { number: { startsWith: 'SUP-DEMO-' } } });
  const demoTickets = [
    {
      number: 'SUP-DEMO-310', subject: 'تعذر مزامنة القناة مع Booking.com', category: 'technical' as const,
      priority: 'high' as const, status: 'open' as const, userId: 'u2', requesterName: 'محمد العتيبي', companyId: 'c1',
      replies: [{ authorId: 'u2', authorName: 'محمد العتيبي', isStaff: false, text: 'القناة توقفت عن المزامنة منذ الصباح.', at: mins(90) }],
    },
    {
      number: 'SUP-DEMO-305', subject: 'استفسار عن فاتورة الاشتراك الأخيرة', category: 'billing' as const,
      priority: 'medium' as const, status: 'pending' as const, userId: 'u2', requesterName: 'محمد العتيبي', companyId: 'c1',
      replies: [
        { authorId: 'u2', authorName: 'محمد العتيبي', isStaff: false, text: 'هل يمكن تفصيل بنود الفاتورة؟', at: mins(1440) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'بالتأكيد، جارٍ تجهيز التفصيل وسنوافيك خلال ساعة.', at: mins(1200) },
      ],
    },
    {
      number: 'SUP-DEMO-298', subject: 'طلب إضافة مستخدم جديد للفريق', category: 'account' as const,
      priority: 'low' as const, status: 'resolved' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'أحتاج إضافة عامل نظافة.', at: mins(4320) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'تمت الإضافة بنجاح. شكراً لك.', at: mins(4200) },
      ],
    },
    {
      number: 'SUP-DEMO-291', subject: 'القفل الذكي لا يستجيب للتطبيق', category: 'technical' as const,
      priority: 'high' as const, status: 'open' as const, userId: 'u5', requesterName: 'خالد المطيري', companyId: 'c3',
      replies: [{ authorId: 'u5', authorName: 'خالد المطيري', isStaff: false, text: 'لا أستطيع فتح القفل من التطبيق إطلاقًا.', at: mins(300) }],
    },

    // ---- Cleaning supervisor (u3 — سارة القحطاني, شركة c2) demo tickets ----
    // A realistic spread of statuses (open / pending / resolved) and priorities
    // (high / medium / low) so the support dashboard for this role is populated
    // and its header counts (Total / مفتوحة / قيد المعالجة / تم حلها) are
    // meaningful for testing.
    {
      number: 'SUP-DEMO-320', subject: 'تعذر رفع صور «بعد» لمهمة تنظيف الوحدة A-12', category: 'technical' as const,
      priority: 'high' as const, status: 'open' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [{ authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'عند محاولة رفع صور ما بعد التنظيف يظهر خطأ ولا تُحفظ الصور.', at: mins(45) }],
    },
    {
      number: 'SUP-DEMO-321', subject: 'طلب إضافة عاملة نظافة جديدة إلى الفريق', category: 'account' as const,
      priority: 'medium' as const, status: 'open' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [{ authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'نحتاج إضافة حساب لعاملة نظافة جديدة انضمت للفريق هذا الأسبوع.', at: mins(180) }],
    },
    {
      number: 'SUP-DEMO-322', subject: 'المهام المكتملة لا تظهر في السجل بشكل صحيح', category: 'technical' as const,
      priority: 'medium' as const, status: 'pending' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'بعض المهام التي اعتمدتها لا تظهر ضمن قائمة المهام المكتملة.', at: mins(600) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'شكراً للإبلاغ، نراجع المشكلة حالياً وسنوافيك بالتحديث قريباً.', at: mins(540) },
      ],
    },
    {
      number: 'SUP-DEMO-323', subject: 'استفسار عن كيفية إعادة مهمة للعامل بعد المراجعة', category: 'other' as const,
      priority: 'low' as const, status: 'pending' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'كيف يمكنني إعادة مهمة تنظيف إلى العامل مع إضافة سبب؟', at: mins(1500) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'من تفاصيل المهمة اضغطي «إعادة للعامل» ثم اكتبي سبب الإعادة.', at: mins(1440) },
      ],
    },
    {
      number: 'SUP-DEMO-324', subject: 'إشعارات المهام العاجلة تصل متأخرة', category: 'technical' as const,
      priority: 'high' as const, status: 'pending' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'إشعارات المهام ذات الأولوية العاجلة تصلني بعد وقت طويل من إنشائها.', at: mins(2100) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'نعمل على تحسين زمن تسليم الإشعارات، سنحدّثك عند الإصلاح.', at: mins(2000) },
      ],
    },
    {
      number: 'SUP-DEMO-325', subject: 'تغيير حالة الوحدة إلى «متاحة» تلقائياً بعد الاعتماد', category: 'other' as const,
      priority: 'low' as const, status: 'resolved' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'هل تتحول الوحدة إلى «متاحة» تلقائياً بعد اعتماد مهمة التنظيف؟', at: mins(3000) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'نعم، عند اعتماد المهمة تتحول حالة الوحدة إلى «متاحة» تلقائياً.', at: mins(2900) },
      ],
    },
    {
      number: 'SUP-DEMO-326', subject: 'خطأ عند تسجيل الدخول برمز التحقق', category: 'technical' as const,
      priority: 'medium' as const, status: 'resolved' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'لم يصلني رمز التحقق عند محاولة الدخول صباح اليوم.', at: mins(5000) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'تم تصحيح إعدادات البريد المرتبطة بحسابك، جرّبي الآن.', at: mins(4900) },
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'تمام، وصلني الرمز ودخلت بنجاح. شكراً لكم.', at: mins(4850) },
      ],
    },
    {
      number: 'SUP-DEMO-327', subject: 'استفسار عن فاتورة مستلزمات التنظيف من المتجر', category: 'billing' as const,
      priority: 'low' as const, status: 'resolved' as const, userId: 'u3', requesterName: 'سارة القحطاني', companyId: 'c2',
      replies: [
        { authorId: 'u3', authorName: 'سارة القحطاني', isStaff: false, text: 'أحتاج نسخة من فاتورة طلب مستلزمات التنظيف الأخير.', at: mins(7000) },
        { authorId: 'u1', authorName: 'فريق الدعم', isStaff: true, text: 'تم إرسال نسخة الفاتورة إلى بريدك الإلكتروني.', at: mins(6900) },
      ],
    },
  ];
  for (const t of demoTickets) {
    await prisma.supportTicket.create({
      data: {
        number: t.number, subject: t.subject, category: t.category, priority: t.priority,
        status: t.status, userId: t.userId, requesterName: t.requesterName, companyId: t.companyId,
        replies: { create: t.replies },
      },
    });
  }
  console.log(`  ✓ ${demoTickets.length} support tickets`);

  // 13) Store catalogue («المتجر») — platform-wide listings, browsable by
  // every role and editable by admins only.
  const demoProducts = [
    { nameAr: 'قفل ذكي VIORA', category: 'smart_locks', price: 890, unit: 'قطعة', description: 'قفل إلكتروني بصمة + رمز' },
    { nameAr: 'معطّر أجواء فاخر', category: 'perfumes', price: 145, unit: 'عبوة', description: 'عطر ضيافة برائحة العود' },
    { nameAr: 'طقم مفروشات سرير', category: 'furniture', price: 620, unit: 'طقم', description: 'قطن مصري 400 خيط' },
    { nameAr: 'مستلزمات ضيافة', category: 'hospitality', price: 75, unit: 'علبة', description: 'شامبو وصابون ومناشف' },
    { nameAr: 'كاميرا مراقبة ذكية', category: 'smart_locks', price: 410, unit: 'قطعة', description: 'كاميرا واي فاي بدقة 2K' },
    { nameAr: 'أريكة استقبال', category: 'furniture', price: 1850, unit: 'قطعة', description: 'أريكة مودرن ثلاثية' },
  ];
  for (const p of demoProducts) {
    await prisma.product.create({ data: p });
  }
  console.log(`  ✓ ${demoProducts.length} store products`);

  console.log('✅ Seed complete.');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
