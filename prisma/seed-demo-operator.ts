/**
 * VIORA — demo data for the operating company "محمد العتيبي" (operator u2, companyId c1).
 *
 * After Phase-4 data isolation, an operator only sees rows whose companyId
 * matches their own. The base seed left محمد العتيبي's company (c1) without a
 * Company row and his properties with companyId=null, so he'd see nothing.
 *
 * This script (idempotent) creates:
 *   • Company c1 (active operator) with محمد العتيبي as the contact.
 *   • Backfills the existing p1/p2/p3 with companyId=c1 (so his old data shows).
 *   • Two NEW properties + units owned by نواف (u7), operated by محمد (u2).
 *   • A spread of bookings (past / current / upcoming, different sources &
 *     statuses) so the calendar + occupancy grid have something to show.
 *   • Cleaning tasks routed to شركة النظافة (c2) and a maintenance task routed
 *     to شركة الصيانة (c3) — to test cross-company task routing.
 *   • A few transactions + guest payments.
 *
 * Safe to re-run: it upserts by stable string IDs (demo-*).
 *
 * Run:  DATABASE_URL=... npx tsx prisma/seed-demo-operator.ts
 */
import { PrismaClient, type MaintenanceFaultType } from '@prisma/client';

const prisma = new PrismaClient();

const COMPANY_ID = 'c1'; // محمد العتيبي's operating company
const OPERATOR_ID = 'u2'; // محمد العتيبي (operator)
const OWNER_ID = 'u7'; // نواف السبيعي (owner)
const CLEANING_CO = 'c2'; // شركة النظافة
const MAINT_CO = 'c3'; // شركة الصيانة
const CLEANER_ID = 'u4'; // فهد الدوسري (cleaning worker)
const TECH_ID = 'u6'; // عبدالله الحربي (maintenance worker)

/** Date helpers — produce ISO datetimes relative to "today". */
const DAY = 24 * 60 * 60 * 1000;
function dayOffset(days: number): Date {
  const d = new Date();
  d.setUTCHours(15, 0, 0, 0); // 3pm check-in/out-ish, UTC-stable
  return new Date(d.getTime() + days * DAY);
}

async function main() {
  console.log('🌱 Seeding demo data for محمد العتيبي (company c1)…');

  // Guard: the base users must exist (run `prisma db seed` first).
  const op = await prisma.user.findUnique({ where: { id: OPERATOR_ID } });
  if (!op) {
    throw new Error(
      'Base users not found. Run the main seed first: npx prisma db seed',
    );
  }

  // 1) Company c1 — make محمد العتيبي's company a real, active operator company.
  await prisma.company.upsert({
    where: { id: COMPANY_ID },
    update: { status: 'active' },
    create: {
      id: COMPANY_ID,
      name: 'شركة العتيبي لتشغيل العقارات',
      type: 'operator',
      status: 'active',
      contactName: 'محمد العتيبي',
      contactEmail: 'operator@viora.sa',
      contactPhone: '+966551112233',
      crNumber: '1010111222',
      vatNumber: '300111222200003',
      activatedAt: new Date(),
    },
  });
  console.log('  ✓ company c1 (شركة العتيبي لتشغيل العقارات) active');

  // 2) Backfill the existing properties so they belong to c1 (they were already
  //    operated by u2). Now isolation will surface them for محمد العتيبي.
  const backfill = await prisma.property.updateMany({
    where: { operatorId: OPERATOR_ID, companyId: null },
    data: { companyId: COMPANY_ID },
  });
  console.log(`  ✓ backfilled ${backfill.count} existing properties → c1`);

  // 3) Two NEW properties for the demo, with units.
  const properties = [
    {
      id: 'demo-prop-1',
      name: 'Olaya Tower Residence',
      nameAr: 'برج العليا السكني',
      address: 'طريق العليا العام، حي العليا',
      city: 'الرياض',
      type: 'apartment' as const,
      units: [
        { id: 'demo-unit-1', unitNumber: 'A-101', floor: 1, bedrooms: 1, bathrooms: 1, price: 320 },
        { id: 'demo-unit-2', unitNumber: 'A-102', floor: 1, bedrooms: 2, bathrooms: 2, price: 480 },
        { id: 'demo-unit-3', unitNumber: 'A-201', floor: 2, bedrooms: 2, bathrooms: 2, price: 500 },
        { id: 'demo-unit-4', unitNumber: 'A-202', floor: 2, bedrooms: 3, bathrooms: 2, price: 650 },
      ],
    },
    {
      id: 'demo-prop-2',
      name: 'Al Nakheel Chalets',
      nameAr: 'شاليهات النخيل',
      address: 'طريق الملك فهد، حي النخيل',
      city: 'الخبر',
      type: 'villa' as const,
      units: [
        { id: 'demo-unit-5', unitNumber: 'شاليه 1', floor: 0, bedrooms: 3, bathrooms: 3, price: 900 },
        { id: 'demo-unit-6', unitNumber: 'شاليه 2', floor: 0, bedrooms: 4, bathrooms: 4, price: 1200 },
      ],
    },
  ];

  for (const p of properties) {
    await prisma.property.upsert({
      where: { id: p.id },
      update: { companyId: COMPANY_ID, operatorId: OPERATOR_ID, ownerId: OWNER_ID },
      create: {
        id: p.id,
        name: p.name,
        nameAr: p.nameAr,
        address: p.address,
        city: p.city,
        type: p.type,
        totalUnits: p.units.length,
        ownerId: OWNER_ID,
        operatorId: OPERATOR_ID,
        companyId: COMPANY_ID,
      },
    });
    for (const u of p.units) {
      await prisma.unit.upsert({
        where: { id: u.id },
        update: { propertyId: p.id, pricePerNight: u.price },
        create: {
          id: u.id,
          propertyId: p.id,
          unitNumber: u.unitNumber,
          floor: u.floor,
          bedrooms: u.bedrooms,
          bathrooms: u.bathrooms,
          status: 'available',
          pricePerNight: u.price,
        },
      });
    }
    console.log(`  ✓ property ${p.nameAr} (${p.units.length} units)`);
  }

  // 4) Bookings — a realistic spread for the calendar / occupancy grid.
  //    [checkIn offset, checkOut offset] in days relative to today.
  const bookings = [
    // Currently checked-in guests (occupy "today").
    { id: 'demo-bk-1', unitId: 'demo-unit-1', propertyId: 'demo-prop-1', guest: 'سلطان الغامدي', phone: '+966500000001', source: 'manual' as const, status: 'checked_in' as const, ci: -2, co: 3, total: 1600, code: '4821' },
    { id: 'demo-bk-2', unitId: 'demo-unit-5', propertyId: 'demo-prop-2', guest: 'ريم العنزي', phone: '+966500000002', source: 'airbnb' as const, status: 'checked_in' as const, ci: -1, co: 2, total: 2700, code: '7390' },
    // Upcoming confirmed bookings.
    { id: 'demo-bk-3', unitId: 'demo-unit-2', propertyId: 'demo-prop-1', guest: 'ماجد الحربي', phone: '+966500000003', source: 'booking_com' as const, status: 'confirmed' as const, ci: 2, co: 5, total: 1440, code: '1188' },
    { id: 'demo-bk-4', unitId: 'demo-unit-4', propertyId: 'demo-prop-1', guest: 'هند الشمري', phone: '+966500000004', source: 'manual' as const, status: 'confirmed' as const, ci: 4, co: 8, total: 2600, code: '5567' },
    { id: 'demo-bk-5', unitId: 'demo-unit-6', propertyId: 'demo-prop-2', guest: 'تركي الدوسري', phone: '+966500000005', source: 'airbnb' as const, status: 'confirmed' as const, ci: 6, co: 10, total: 4800, code: '9021' },
    { id: 'demo-bk-6', unitId: 'demo-unit-3', propertyId: 'demo-prop-1', guest: 'لمى القرني', phone: '+966500000006', source: 'agoda' as const, status: 'confirmed' as const, ci: 1, co: 4, total: 1500, code: '3344' },
    // A past (completed) stay — feeds history + a cleaning task on checkout.
    { id: 'demo-bk-7', unitId: 'demo-unit-2', propertyId: 'demo-prop-1', guest: 'بدر العتيبي', phone: '+966500000007', source: 'manual' as const, status: 'checked_out' as const, ci: -7, co: -2, total: 2400, code: '2255' },
    // A cancelled booking (should NOT block the calendar).
    { id: 'demo-bk-8', unitId: 'demo-unit-1', propertyId: 'demo-prop-1', guest: 'نوف السبيعي', phone: '+966500000008', source: 'booking_com' as const, status: 'cancelled' as const, ci: 5, co: 7, total: 640, code: null },
  ];

  for (const b of bookings) {
    await prisma.booking.upsert({
      where: { id: b.id },
      update: {},
      create: {
        id: b.id,
        unitId: b.unitId,
        propertyId: b.propertyId,
        ownerId: OWNER_ID,
        operatorId: OPERATOR_ID,
        guestName: b.guest,
        guestPhone: b.phone,
        source: b.source,
        status: b.status,
        checkIn: dayOffset(b.ci),
        checkOut: dayOffset(b.co),
        totalAmount: b.total,
        commission: Math.round(b.total * 0.1),
        smartLockCode: b.code ?? undefined,
        notes: 'حجز تجريبي',
      },
    });
  }
  console.log(`  ✓ ${bookings.length} bookings (mixed statuses)`);

  // 5) Tasks — routed to the cleaning (c2) and maintenance (c3) companies.
  //    companyId = the operating company that owns the task (c1).
  //    assigneeCompanyId = the executor company that performs it.
  const tasks = [
    {
      id: 'demo-task-1', type: 'cleaning' as const, status: 'new' as const, priority: 'high' as const,
      title: 'تنظيف بعد المغادرة — A-102', unitId: 'demo-unit-2', propertyId: 'demo-prop-1',
      bookingId: 'demo-bk-7', assigneeCompanyId: CLEANING_CO, assignedTo: CLEANER_ID, sched: -2,
      description: 'تنظيف شامل وتغيير المفروشات بعد مغادرة الضيف.',
    },
    {
      id: 'demo-task-2', type: 'cleaning' as const, status: 'in_progress' as const, priority: 'medium' as const,
      title: 'تنظيف دوري — شاليه 1', unitId: 'demo-unit-5', propertyId: 'demo-prop-2',
      assigneeCompanyId: CLEANING_CO, assignedTo: CLEANER_ID, sched: 0,
      description: 'تنظيف يومي وتجهيز للضيف القادم.',
    },
    {
      id: 'demo-task-3', type: 'maintenance' as const, status: 'new' as const, priority: 'urgent' as const,
      title: 'تكييف لا يبرد — شاليه 2', unitId: 'demo-unit-6', propertyId: 'demo-prop-2',
      assigneeCompanyId: MAINT_CO, assignedTo: TECH_ID, sched: 1,
      description: 'بلاغ من الضيف أن مكيف الصالة لا يبرد بشكل كافٍ.',
      faultType: 'hvac',
    },
    {
      id: 'demo-task-4', type: 'cleaning' as const, status: 'approved' as const, priority: 'low' as const,
      title: 'تنظيف مكتمل — A-201', unitId: 'demo-unit-3', propertyId: 'demo-prop-1',
      assigneeCompanyId: CLEANING_CO, assignedTo: CLEANER_ID, sched: -3,
      description: 'تم التنظيف والموافقة.',
    },
  ];

  for (const t of tasks) {
    await prisma.task.upsert({
      where: { id: t.id },
      update: {},
      create: {
        id: t.id,
        type: t.type,
        status: t.status,
        priority: t.priority,
        title: t.title,
        description: t.description,
        unitId: t.unitId,
        propertyId: t.propertyId,
        bookingId: 'bookingId' in t ? (t as { bookingId?: string }).bookingId : undefined,
        companyId: COMPANY_ID,
        assigneeCompanyId: t.assigneeCompanyId,
        assignedCompany: t.assigneeCompanyId === CLEANING_CO ? 'شركة النظافة' : 'شركة الصيانة',
        assignedTo: t.assignedTo,
        scheduledDate: dayOffset(t.sched),
        createdBy: OPERATOR_ID,
        faultType: 'faultType' in t
          ? ((t as { faultType?: string }).faultType as MaintenanceFaultType | undefined)
          : undefined,
      },
    });
  }
  console.log(`  ✓ ${tasks.length} tasks (routed to النظافة/الصيانة)`);

  // 6) Transactions — revenue from confirmed/checked bookings + one expense.
  const txns = [
    { id: 'demo-tx-1', bookingId: 'demo-bk-1', unitId: 'demo-unit-1', propertyId: 'demo-prop-1', type: 'revenue' as const, amount: 1600, category: 'booking', desc: 'إيراد حجز — سلطان الغامدي', date: -2 },
    { id: 'demo-tx-2', bookingId: 'demo-bk-2', unitId: 'demo-unit-5', propertyId: 'demo-prop-2', type: 'revenue' as const, amount: 2700, category: 'booking', desc: 'إيراد حجز — ريم العنزي', date: -1 },
    { id: 'demo-tx-3', bookingId: 'demo-bk-7', unitId: 'demo-unit-2', propertyId: 'demo-prop-1', type: 'revenue' as const, amount: 2400, category: 'booking', desc: 'إيراد حجز — بدر العتيبي', date: -7 },
    { id: 'demo-tx-4', bookingId: null, unitId: 'demo-unit-6', propertyId: 'demo-prop-2', type: 'expense' as const, amount: 350, category: 'maintenance', desc: 'صيانة تكييف — شاليه 2', date: 0 },
  ];
  for (const tx of txns) {
    await prisma.transaction.upsert({
      where: { id: tx.id },
      update: {},
      create: {
        id: tx.id,
        bookingId: tx.bookingId ?? undefined,
        unitId: tx.unitId,
        propertyId: tx.propertyId,
        ownerId: OWNER_ID,
        type: tx.type,
        amount: tx.amount,
        description: tx.desc,
        category: tx.category,
        date: dayOffset(tx.date),
      },
    });
  }
  console.log(`  ✓ ${txns.length} transactions`);

  // 7) A couple of guest payments (in halalas) so payment summaries are live.
  //    New links are always ONE payment for the outstanding balance (`full`, or
  //    `custom` for an explicit amount) — demo-pay-2 keeps the historical
  //    `deposit` type ON PURPOSE as legacy data, so the list badge and the
  //    "paid so far" maths stay exercised against a real half-paid booking
  //    (72000 of demo-bk-3's 144000). demo-pay-3 is an OPEN link, so it must
  //    look like one minted today: the full remaining balance of demo-bk-4
  //    (260000 halalas, nothing paid yet).
  const payments = [
    { id: 'demo-pay-1', bookingId: 'demo-bk-1', amount: 160000, type: 'full' as const, status: 'paid' as const, desc: 'دفعة كاملة — حجز برج العليا' },
    { id: 'demo-pay-2', bookingId: 'demo-bk-3', amount: 72000, type: 'deposit' as const, status: 'paid' as const, desc: 'عربون — حجز شاليهات النخيل' },
    { id: 'demo-pay-3', bookingId: 'demo-bk-4', amount: 260000, type: 'full' as const, status: 'initiated' as const, desc: 'المبلغ المستحق — حجز قيد الانتظار' },
  ];
  for (const pay of payments) {
    await prisma.payment.upsert({
      where: { id: pay.id },
      update: {},
      create: {
        id: pay.id,
        bookingId: pay.bookingId,
        amount: pay.amount,
        currency: 'SAR',
        type: pay.type,
        status: pay.status,
        provider: 'mock',
        description: pay.desc,
      },
    });
  }
  console.log(`  ✓ ${payments.length} guest payments`);

  // 8) Platform-level demo data so the system manager (admin) dashboard shows
  //    meaningful numbers: assign c1 a paid plan, then add a spread of other
  //    tenant companies (operators / cleaning / maintenance) across statuses,
  //    plus settled subscription payments for the active paying ones.
  const proPlan = await prisma.plan.findUnique({ where: { slug: 'pro' } });
  const enterprisePlan = await prisma.plan.findUnique({ where: { slug: 'enterprise' } });
  const basicPlan = await prisma.plan.findUnique({ where: { slug: 'basic' } });

  // Give محمد العتيبي's company the احترافي plan (so it counts toward MRR).
  if (proPlan) {
    await prisma.company.update({
      where: { id: COMPANY_ID },
      data: { planId: proPlan.id },
    });
  }

  // Additional tenant companies for the platform view.
  const tenants = [
    {
      id: 'demo-co-clean-1', name: 'شركة لمسات النظافة', type: 'cleaning' as const,
      status: 'active' as const, contactName: 'سعد القحطاني', contactEmail: 'clean1@viora.sa',
      contactPhone: '+966552223344', planId: basicPlan?.id ?? null, pay: 0,
    },
    {
      id: 'demo-co-clean-2', name: 'نظافة الرياض الذكية', type: 'cleaning' as const,
      status: 'active' as const, contactName: 'ماجد العنزي', contactEmail: 'clean2@viora.sa',
      contactPhone: '+966552223355', planId: proPlan?.id ?? null, pay: proPlan?.priceMinor ?? 0,
    },
    {
      id: 'demo-co-maint-1', name: 'شركة الإتقان للصيانة', type: 'maintenance' as const,
      status: 'active' as const, contactName: 'خالد المطيري', contactEmail: 'maint1@viora.sa',
      contactPhone: '+966553334455', planId: proPlan?.id ?? null, pay: proPlan?.priceMinor ?? 0,
    },
    {
      id: 'demo-co-maint-2', name: 'صيانة الخليج المتقدمة', type: 'maintenance' as const,
      status: 'awaiting_payment' as const, contactName: 'يوسف الشمري', contactEmail: 'maint2@viora.sa',
      contactPhone: '+966553334466', planId: enterprisePlan?.id ?? null, pay: 0,
    },
    {
      id: 'demo-co-op-2', name: 'شركة منازل الراقية للتشغيل', type: 'operator' as const,
      status: 'active' as const, contactName: 'بدر الدوسري', contactEmail: 'op2@viora.sa',
      contactPhone: '+966554445566', planId: enterprisePlan?.id ?? null, pay: enterprisePlan?.priceMinor ?? 0,
    },
    {
      id: 'demo-co-op-3', name: 'شركة ضيافة المدن', type: 'operator' as const,
      status: 'pending' as const, contactName: 'تركي الحارثي', contactEmail: 'op3@viora.sa',
      contactPhone: '+966554445577', planId: basicPlan?.id ?? null, pay: 0,
    },
  ];

  let subPays = 0;
  for (const t of tenants) {
    await prisma.company.upsert({
      where: { id: t.id },
      update: { status: t.status, planId: t.planId },
      create: {
        id: t.id,
        name: t.name,
        type: t.type,
        status: t.status,
        contactName: t.contactName,
        contactEmail: t.contactEmail,
        contactPhone: t.contactPhone,
        planId: t.planId,
        approvedAt: t.status === 'active' || t.status === 'awaiting_payment' ? new Date() : null,
        activatedAt: t.status === 'active' ? new Date() : null,
      },
    });

    // Settled subscription payment for active, paying companies.
    if (t.status === 'active' && t.pay > 0) {
      await prisma.payment.upsert({
        where: { id: `demo-sub-${t.id}` },
        update: {},
        create: {
          id: `demo-sub-${t.id}`,
          companyId: t.id,
          amount: t.pay,
          currency: 'SAR',
          type: 'subscription',
          status: 'paid',
          provider: 'mock',
          description: `اشتراك المنصة — ${t.name}`,
          paidAt: dayOffset(-5),
        },
      });
      subPays++;
    }
  }

  // A paid subscription for محمد العتيبي's own company this month too.
  if (proPlan) {
    await prisma.payment.upsert({
      where: { id: 'demo-sub-c1' },
      update: {},
      create: {
        id: 'demo-sub-c1',
        companyId: COMPANY_ID,
        amount: proPlan.priceMinor,
        currency: 'SAR',
        type: 'subscription',
        status: 'paid',
        provider: 'mock',
        description: 'اشتراك المنصة — شركة العتيبي لتشغيل العقارات',
        paidAt: dayOffset(-2),
      },
    });
    subPays++;
  }
  console.log(`  ✓ ${tenants.length} platform tenant companies + ${subPays} subscription payments`);

  console.log('✅ Demo data ready for محمد العتيبي.');
  console.log('   Login: operator@viora.sa  (dev OTP: 1234)');
  console.log('   Admin: admin@viora.sa     (dev OTP: 1234)');
}

main()
  .catch((e) => {
    console.error('❌ Demo seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
