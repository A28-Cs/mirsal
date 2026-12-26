// VIORA — live end-to-end verification of the BOOKING EDIT / EXTEND-STAY path
// (PATCH /api/bookings/[id], src/lib/availability.ts, src/lib/payments/void.ts,
// the new 'booking_dates_changed' automation trigger).
//
// Covers the three gaps closed alongside this feature:
//   B-T1  extending a stay on a unit WITH pricePerNight recalculates nights +
//         total and voids a now-stale (wrong-amount) payment link.
//   B-T2  extending a stay into another booking's dates on the same unit is
//         rejected (checkBookingConflict), and nothing is written.
//   B-T3  extending a stay on a unit WITHOUT pricePerNight leaves totalAmount
//         untouched but returns `priceRecalcWarning: true` instead of silently
//         drifting out of sync with nightsCount.
//   B-T4  a pure date edit fires the new 'booking_dates_changed' trigger
//         (AutomationLog + a real WhatsApp message), independent of the
//         status-change trigger, which keeps firing unaffected (regression).
//
// Self-contained and self-cleaning, modeled on scripts/verify-automations.ts:
// every row is prefixed `autoverify-bkedit-`, cleanup runs at start AND in a
// `finally`, and every rule's enabled-state is snapshotted/restored so a
// crashed run can be repaired with `--cleanup` alone.
//
// Usage:
//   1. Start the dev server (VERIFY_BASE_URL if not http://localhost:3000).
//   2. npx tsx --env-file=.env scripts/verify-booking-edit.ts
//        --keep      skip the final cleanup
//        --cleanup   cleanup + restore only (crash recovery)
//
// ⚠️ LIVE PROVIDERS BY DESIGN — same convention as verify-automations.ts: the
// 'booking_dates_changed' WhatsApp case is real, sent to the developer's own
// contact details, never a third party.

import { createHmac, randomBytes } from 'node:crypto';
import { writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import { ensureDefaultRows } from '../src/lib/messages/whatsapp-case-templates';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'autoverify-bkedit-';
const STATE_FILE = join(tmpdir(), 'viora-autoverify-bkedit-state.json');
const WA_RULE_ID = 'sys_wa_booking_dates_changed';

// The real recipient for every live send in this run (the app owner's own
// contact details — same convention as scripts/verify-automations.ts).
const GUEST_PHONE = '+201275146957';
const GUEST_EMAIL = 'ahmed.28.cs.0x6@gmail.com';

const MODE_CLEANUP = process.argv.includes('--cleanup');
const MODE_KEEP = process.argv.includes('--keep');

// ---------------------------------------------------------------------------
// Session minting (same construction as src/lib/auth/session.ts)
// ---------------------------------------------------------------------------

function authSecret(): string {
  const v = process.env.AUTH_SECRET;
  if (!v) throw new Error('AUTH_SECRET not set');
  return v;
}
function sign(token: string): string {
  return createHmac('sha256', authSecret()).update(token).digest('hex');
}
async function mintCookie(userId: string): Promise<string> {
  const token = `${PREFIX}${randomBytes(16).toString('hex')}`;
  await prisma.session.create({
    data: { token, userId, expiresAt: new Date(Date.now() + 3600_000) },
  });
  return `viora_session=${token}.${sign(token)}`;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

interface Res {
  status: number;
  body: { ok?: boolean; data?: unknown; error?: string; priceRecalcWarning?: boolean } | null;
}
async function req(
  method: string,
  path: string,
  opts: { cookie?: string; body?: unknown } = {},
): Promise<Res> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => null)) as Res['body'];
  return { status: res.status, body };
}
const POST = (p: string, body: unknown, cookie?: string) => req('POST', p, { body, cookie });
const PATCH = (p: string, body: unknown, cookie?: string) => req('PATCH', p, { body, cookie });

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

interface Row {
  id: string;
  label: string;
  ok: boolean;
  actual: string;
}
const rows: Row[] = [];
let pass = 0;
let fail = 0;
const notes: string[] = [];

function assert(id: string, cond: boolean, label: string, actual = '') {
  rows.push({ id, label, ok: cond, actual });
  if (cond) {
    pass++;
    console.log(`  ✅ [${id}] ${label}${actual ? ` — ${actual}` : ''}`);
  } else {
    fail++;
    console.log(`  ❌ [${id}] ${label}${actual ? ` — ${actual}` : ''}`);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Messages carry no rule id, so a rule's message is found by its rendered
 * body. `dispatchMessage` races the real send against an 8s timeout and
 * returns ok:false on timeout while the send continues in the background —
 * so poll the row until it leaves `queued`.
 */
async function messageByBody(bookingId: string, needle: string, waitMs = 30_000) {
  const deadline = Date.now() + waitMs;
  let last: Awaited<ReturnType<typeof prisma.message.findFirst>> = null;
  for (;;) {
    last = await prisma.message.findFirst({
      where: { bookingId, body: { contains: needle } },
      orderBy: { createdAt: 'desc' },
    });
    if (last && last.status !== 'queued') return last;
    if (Date.now() > deadline) return last;
    await sleep(1500);
  }
}

// ---------------------------------------------------------------------------
// State snapshot (rule enabled-flags) — survives a crash
// ---------------------------------------------------------------------------

interface SavedState {
  rules: { id: string; enabled: boolean }[];
}
function writeState(s: SavedState) {
  writeFileSync(STATE_FILE, JSON.stringify(s), 'utf8');
}
function readState(): SavedState | null {
  if (!existsSync(STATE_FILE)) return null;
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as SavedState;
  } catch {
    return null;
  }
}

async function snapshotAndDisableRules() {
  const all = await prisma.automationRule.findMany({ select: { id: true, enabled: true } });
  writeState({ rules: all.map((r) => ({ id: r.id, enabled: r.enabled })) });
  await prisma.automationRule.updateMany({ where: { enabled: true }, data: { enabled: false } });
  console.log(`  · snapshotted ${all.length} rules, disabled all for the run`);
}

async function restoreRules() {
  const state = readState();
  if (!state) return;
  for (const r of state.rules) {
    await prisma.automationRule
      .update({ where: { id: r.id }, data: { enabled: r.enabled } })
      .catch(() => null);
  }
  unlinkSync(STATE_FILE);
  console.log(`  · restored enabled-state for ${state.rules.length} rules`);
}

// ---------------------------------------------------------------------------
// Cleanup — FK-safe order
// ---------------------------------------------------------------------------

async function cleanup() {
  const p = { startsWith: PREFIX };
  await prisma.automationLog.deleteMany({ where: { OR: [{ bookingId: p }, { ruleName: p }] } });
  await prisma.automationRule.deleteMany({ where: { isSystem: false, OR: [{ id: p }, { name: p }] } });
  await prisma.payment.deleteMany({ where: { OR: [{ id: p }, { bookingId: p }] } });
  await prisma.message.deleteMany({ where: { bookingId: p } });
  await prisma.booking.deleteMany({ where: { id: p } });
  await prisma.session.deleteMany({ where: { token: p } });
  await prisma.unit.deleteMany({ where: { id: p } });
  await prisma.property.deleteMany({ where: { id: p } });
  await prisma.user.deleteMany({ where: { id: p } });
  await prisma.company.deleteMany({ where: { id: p } });
}

const iso = (d: Date) => d.toISOString();
const day = (n: number) => new Date(Date.now() + n * 86_400_000);

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log(`\n═══ VIORA booking-edit verification — ${BASE} ═══\n`);

  await prisma.$queryRaw`SELECT 1`;

  if (MODE_CLEANUP) {
    console.log('--- cleanup-only mode ---');
    await cleanup();
    await restoreRules();
    console.log('done.\n');
    return;
  }

  console.log('--- pre-flight ---');
  await cleanup(); // recover from any interrupted previous run
  await snapshotAndDisableRules();

  try {
    // ---------------- Seed ----------------
    console.log('\n--- seeding fixtures ---');
    const opCo = await prisma.company.create({
      data: {
        id: `${PREFIX}op-co`,
        name: 'Autoverify Bkedit Operator Co',
        type: 'operator',
        status: 'active',
        contactName: 'Autoverify Operator',
        contactEmail: `${PREFIX}op-co@example.com`,
        contactPhone: '0500000031',
      },
    });
    const ownerCo = await prisma.company.create({
      data: {
        id: `${PREFIX}owner-co`,
        name: 'Autoverify Bkedit Owner Shell',
        type: 'owner',
        status: 'active',
        contactName: 'Autoverify Owner',
        contactEmail: `${PREFIX}owner-co@example.com`,
        contactPhone: '0500000032',
      },
    });
    const opUser = await prisma.user.create({
      data: {
        id: `${PREFIX}op`,
        name: 'Autoverify Operator',
        email: `${PREFIX}op@example.com`,
        phone: '0500000041',
        role: 'operator',
        companyId: opCo.id,
        isActive: true,
      },
    });
    const ownerUser = await prisma.user.create({
      data: {
        id: `${PREFIX}owner`,
        name: 'Autoverify Owner',
        email: `${PREFIX}owner@example.com`,
        phone: '0500000042',
        role: 'owner',
        companyId: ownerCo.id,
        isActive: true,
      },
    });
    const property = await prisma.property.create({
      data: {
        id: `${PREFIX}prop`,
        name: 'Autoverify Bkedit Property',
        nameAr: 'عقار تحقق التعديل',
        address: 'Test',
        city: 'Riyadh',
        type: 'apartment',
        ownerId: ownerUser.id,
        operatorId: opUser.id,
        companyId: opCo.id,
        totalUnits: 2,
      },
    });
    const unitPriced = await prisma.unit.create({
      data: {
        id: `${PREFIX}unit-priced`,
        propertyId: property.id,
        unitNumber: '701',
        floor: 7,
        bedrooms: 1,
        bathrooms: 1,
        status: 'available',
        pricePerNight: 100,
      },
    });
    const unitNoPrice = await prisma.unit.create({
      data: {
        id: `${PREFIX}unit-nopricePerNight`,
        propertyId: property.id,
        unitNumber: '702',
        floor: 7,
        bedrooms: 1,
        bathrooms: 1,
        status: 'available',
        pricePerNight: 0,
      },
    });

    const opCookie = await mintCookie(opUser.id);

    // Ensure the new WhatsApp case's system rule exists and is enabled,
    // regardless of whatever this dev DB's Settings page has visited before
    // (the snapshot above may have just disabled a pre-existing row).
    await ensureDefaultRows();
    await prisma.automationRule.update({ where: { id: WA_RULE_ID }, data: { enabled: true } }).catch(() => null);

    // A plain custom rule on the EXISTING 'booking_checked_in' trigger, so
    // B-T4 can prove the new trigger fires independently of — and doesn't
    // interfere with — a status-transition trigger that already worked.
    const R_CHECKIN = `${PREFIX}r-checkin`;
    await prisma.automationRule.create({
      data: {
        id: R_CHECKIN,
        name: R_CHECKIN,
        trigger: 'booking_checked_in',
        enabled: true,
        isSystem: false,
        actions: [
          { type: 'create_notification', params: { message: 'تحقق آلي دخول: {{guestName}}' } },
        ] as unknown as Prisma.InputJsonValue,
        conditions: {} as unknown as Prisma.InputJsonValue,
      },
    });

    // =====================================================================
    // B-T1 — extend a stay on a unit WITH pricePerNight: nights/total
    // recalculate and a stale (now wrong-amount) payment link is voided.
    // =====================================================================
    console.log('\n--- B-T1: تمديد إقامة على وحدة بسعر محدد ---');
    const b1 = `${PREFIX}b1`;
    {
      const r = await POST(
        '/api/bookings',
        {
          id: b1,
          unitId: unitPriced.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(10)),
          checkOut: iso(day(12)), // 2 nights × 100 = 200
          source: 'manual',
          totalAmount: 200,
        },
        opCookie,
      );
      assert('B-T1-post', r.status === 201, 'إنشاء حجز أولي (ليلتان)', `HTTP ${r.status} ${r.body?.error ?? ''}`);
    }
    await prisma.payment.create({
      data: {
        id: `${PREFIX}pay-b1`,
        amount: 20000, // 200 SAR in halalas — matches the pre-extension balance
        currency: 'SAR',
        description: 'Autoverify pre-extension link',
        status: 'initiated',
        type: 'full',
        provider: 'tap',
        providerId: `${PREFIX}chg-b1`,
        bookingId: b1,
      },
    });
    {
      const r = await PATCH(
        `/api/bookings/${b1}`,
        { checkOut: iso(day(14)) }, // extend to 4 nights, no explicit totalAmount
        opCookie,
      );
      const d = (r.body?.data ?? {}) as { nightsCount?: number; totalAmount?: number };
      assert('B-T1-patch', r.status === 200, 'تمديد المغادرة عبر API', `HTTP ${r.status} ${r.body?.error ?? ''}`);
      assert('B-T1-nights', d.nightsCount === 4, 'عدد الليالي أُعيد احتسابه إلى 4', `nightsCount=${d.nightsCount}`);
      assert('B-T1-total', d.totalAmount === 400, 'الإجمالي أُعيد احتسابه إلى 400 (4×100)', `totalAmount=${d.totalAmount}`);
    }
    {
      const pay = await prisma.payment.findUnique({ where: { id: `${PREFIX}pay-b1` } });
      assert(
        'B-T1-void',
        pay?.status === 'canceled',
        'رابط الدفع القديم (بمبلغ خاطئ الآن) أُبطل تلقائياً',
        `status=${pay?.status}`,
      );
    }

    // =====================================================================
    // B-T2 — extending into another booking's dates on the same unit is
    // rejected, and nothing changes.
    // =====================================================================
    console.log('\n--- B-T2: تمديد يتعارض مع حجز آخر على نفس الوحدة ---');
    const b2 = `${PREFIX}b2`;
    {
      const r = await POST(
        '/api/bookings',
        {
          id: b2,
          unitId: unitPriced.id,
          guestName: 'ضيف آخر',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(20)),
          checkOut: iso(day(22)),
          source: 'manual',
          totalAmount: 200,
        },
        opCookie,
      );
      assert('B-T2-post', r.status === 201, 'إنشاء حجز ثانٍ لاحق على نفس الوحدة', `HTTP ${r.status}`);
    }
    const beforeB1 = await prisma.booking.findUnique({ where: { id: b1 } });
    {
      // b1 is now [day10, day14); extending to day21 would overlap b2 [day20, day22).
      const r = await PATCH(`/api/bookings/${b1}`, { checkOut: iso(day(21)) }, opCookie);
      assert(
        'B-T2-reject',
        r.status === 409 || r.status === 400,
        'التمديد المتعارض مرفوض',
        `HTTP ${r.status} ${r.body?.error ?? ''}`,
      );
    }
    {
      const afterB1 = await prisma.booking.findUnique({ where: { id: b1 } });
      assert(
        'B-T2-unchanged',
        afterB1?.checkOut.getTime() === beforeB1?.checkOut.getTime(),
        'حجز b1 لم يتغيّر بعد الرفض',
        `checkOut=${afterB1?.checkOut.toISOString()}`,
      );
    }

    // =====================================================================
    // B-T3 — extend a stay on a unit WITHOUT pricePerNight: totalAmount is
    // left untouched (not silently wrong) and priceRecalcWarning is returned.
    // =====================================================================
    console.log('\n--- B-T3: تمديد إقامة على وحدة بلا سعر لليلة محدد ---');
    const b3 = `${PREFIX}b3`;
    {
      const r = await POST(
        '/api/bookings',
        {
          id: b3,
          unitId: unitNoPrice.id,
          guestName: 'ضيف بلا سعر',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(30)),
          checkOut: iso(day(32)),
          source: 'manual',
          totalAmount: 150, // manually negotiated — unit has no pricePerNight
        },
        opCookie,
      );
      assert('B-T3-post', r.status === 201, 'إنشاء حجز على وحدة بلا سعر لليلة', `HTTP ${r.status}`);
    }
    await prisma.payment.create({
      data: {
        id: `${PREFIX}pay-b3`,
        amount: 15000, // matches the 150 SAR balance
        currency: 'SAR',
        description: 'Autoverify pre-extension link (no rate unit)',
        status: 'initiated',
        type: 'full',
        provider: 'tap',
        providerId: `${PREFIX}chg-b3`,
        bookingId: b3,
      },
    });
    {
      const r = await PATCH(`/api/bookings/${b3}`, { checkOut: iso(day(35)) }, opCookie);
      const d = (r.body?.data ?? {}) as { nightsCount?: number; totalAmount?: number; priceRecalcWarning?: boolean };
      assert('B-T3-patch', r.status === 200, 'تمديد المغادرة على وحدة بلا سعر', `HTTP ${r.status}`);
      assert('B-T3-nights', d.nightsCount === 5, 'عدد الليالي أُعيد احتسابه إلى 5 رغم غياب السعر', `nightsCount=${d.nightsCount}`);
      assert(
        'B-T3-total-unchanged',
        d.totalAmount === 150,
        'الإجمالي تُرك كما هو (لا تخمين) رغم تغيّر عدد الليالي',
        `totalAmount=${d.totalAmount}`,
      );
      assert(
        'B-T3-warning',
        d.priceRecalcWarning === true,
        'الاستجابة تحمل priceRecalcWarning ليعرف المُشغّل أن يُدخل السعر يدوياً',
        `priceRecalcWarning=${d.priceRecalcWarning}`,
      );
    }
    {
      const pay = await prisma.payment.findUnique({ where: { id: `${PREFIX}pay-b3` } });
      assert(
        'B-T3-no-void',
        pay?.status === 'initiated',
        'لا إبطال لرابط الدفع لأن الإجمالي لم يتغيّر فعلياً',
        `status=${pay?.status}`,
      );
    }

    // =====================================================================
    // B-T4 — the new 'booking_dates_changed' trigger fires on a pure date
    // edit (independent of status), and existing status triggers still work.
    // =====================================================================
    console.log('\n--- B-T4: مشغّل booking_dates_changed + عدم تأثر مشغّلات الحالة ---');
    {
      const logs = await prisma.automationLog.findMany({ where: { ruleId: WA_RULE_ID, bookingId: b1 } });
      const msg = await messageByBody(b1, 'تم تحديث حجزك');
      assert('B-T4-log', logs.length === 1 && logs[0].success, 'سجل أتمتة booking_dates_changed كُتب لتمديد b1', logs[0]?.summary ?? 'لا سجل');
      assert(
        'B-T4-wa',
        !!msg && msg.channel === 'whatsapp' && msg.status === 'sent' && msg.body.includes('701'),
        'رسالة واتساب حقيقية بتواريخ الحجز الجديدة أُرسلت للضيف',
        `status=${msg?.status} provider=${msg?.provider}`,
      );
    }
    {
      // A status-only change (no dates) must NOT fire booking_dates_changed —
      // b3 already carries ONE such log from its B-T3 date extension, so the
      // regression check is "no NEW log appears", not "zero logs ever".
      const before = await prisma.automationLog.count({ where: { ruleId: WA_RULE_ID, bookingId: b3 } });
      const r = await PATCH(`/api/bookings/${b3}`, { status: 'checked_in' }, opCookie);
      assert('B-T4-status-patch', r.status === 200, 'تسجيل دخول b3 (بلا تغيير تواريخ)', `HTTP ${r.status}`);
      const after = await prisma.automationLog.count({ where: { ruleId: WA_RULE_ID, bookingId: b3 } });
      assert(
        'B-T4-no-fire',
        after === before,
        'تغيير الحالة وحده لا يُشغّل سجلاً جديداً لـ booking_dates_changed',
        `before=${before} after=${after}`,
      );
      const checkinLogs = await prisma.automationLog.findMany({ where: { ruleId: R_CHECKIN, bookingId: b3 } });
      assert(
        'B-T4-regression',
        checkinLogs.length === 1 && checkinLogs[0].success,
        'مشغّل booking_checked_in الحالي ما زال يعمل بلا تأثر (لم ينكسر بإضافة المشغّل الجديد)',
        checkinLogs[0]?.summary ?? 'لا سجل',
      );
    }
    {
      // A combined status+date edit still fires BOTH triggers, not just one.
      const r = await PATCH(
        `/api/bookings/${b2}`,
        { status: 'checked_in', checkOut: iso(day(23)) },
        opCookie,
      );
      assert('B-T4-combo-patch', r.status === 200, 'تعديل مركّب (حالة + تاريخ) لـ b2', `HTTP ${r.status}`);
      const dateLogs = await prisma.automationLog.findMany({ where: { ruleId: WA_RULE_ID, bookingId: b2 } });
      assert(
        'B-T4-combo',
        dateLogs.length === 1 && dateLogs[0].success,
        'التعديل المركّب أطلق booking_dates_changed أيضاً',
        dateLogs[0]?.summary ?? 'لا سجل',
      );
      const checkinLogs = await prisma.automationLog.findMany({ where: { ruleId: R_CHECKIN, bookingId: b2 } });
      assert(
        'B-T4-combo-status',
        checkinLogs.length === 1 && checkinLogs[0].success,
        'التعديل المركّب أطلق booking_checked_in أيضاً — كلا المشغّلين مستقلان',
        checkinLogs[0]?.summary ?? 'لا سجل',
      );
    }

    // ---------------- Report ----------------
    console.log('\n═══════════════ النتيجة ═══════════════');
    for (const r of rows) {
      console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.id.padEnd(20)} | ${r.label}${r.actual ? ` — ${r.actual}` : ''}`);
    }
    console.log(`\n✅ ${pass} نجح   ❌ ${fail} فشل`);
    if (notes.length) {
      console.log('\nملاحظات:');
      for (const n of notes) console.log(`  · ${n}`);
    }
    if (MODE_KEEP) {
      console.log('\n--keep: البيانات باقية. للتنظيف لاحقاً:');
      console.log('  npx tsx --env-file=.env scripts/verify-booking-edit.ts --cleanup');
    }
  } finally {
    if (!MODE_KEEP) {
      console.log('\n--- cleanup ---');
      await cleanup();
      await restoreRules();
      console.log('  · تم حذف كل بيانات الاختبار واستعادة حالة القواعد');
    }
  }
}

main()
  .catch((e) => {
    console.error('\n💥 السكربت انهار:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    if (fail > 0) process.exitCode = 1;
  });
