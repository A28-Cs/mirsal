// VIORA — live end-to-end verification of the AUTOMATION module
// (src/lib/automation/{engine,actions,triggers}.ts + /api/automations/*).
//
// Fires every one of the 8 triggers against a RUNNING dev server and asserts
// that every one of the 7 actions really happens: rules matched, conditions
// honoured, messages dispatched, tasks/payments/notifications/logs written.
//
// Self-contained and self-cleaning: every row it creates is prefixed
// `autoverify-` (indirect rows created BY the engine are reachable through a
// prefixed bookingId / propertyId / title), cleanup runs at start AND in a
// `finally`, and the enabled-state of every pre-existing rule is snapshotted
// to a state file and restored — so a crashed run can be repaired with
// `--cleanup` alone.
//
// Usage:
//   1. Start the dev server (this repo's convention: port 3000 or 3100 —
//      set VERIFY_BASE_URL if elsewhere).
//   2. npx tsx --env-file=.env scripts/verify-automations.ts
//        --keep      run the matrix but skip the final cleanup (for the UI pass)
//        --cleanup   cleanup + restore only (crash recovery / after the UI pass)
//
// ⚠️ LIVE PROVIDERS BY DESIGN. This repo's .env points at real WaslaTech
// WhatsApp, real SMTP and a live Tap key, and the user explicitly asked to
// test it exactly as configured. Every guest contact below is therefore the
// user's OWN phone/email — never a third party — and the Tap links created
// are small, unpaid, and voided by the cancellation step.

import { createHmac, randomBytes } from 'node:crypto';
import { writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import { processInboundBooking } from '../src/lib/channels/inbound';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'autoverify-';
const STATE_FILE = join(tmpdir(), 'viora-autoverify-state.json');

// The real recipient for every live send in this run (the app owner's own
// contact details, supplied for this verification).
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
  body: { ok?: boolean; data?: unknown; error?: string } | null;
}
async function req(
  method: string,
  path: string,
  opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Res> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers ?? {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => null)) as Res['body'];
  return { status: res.status, body };
}
const GET = (p: string, cookie?: string) => req('GET', p, { cookie });
const POST = (p: string, body: unknown, cookie?: string) => req('POST', p, { body, cookie });
const PATCH = (p: string, body: unknown, cookie?: string) => req('PATCH', p, { body, cookie });
const DEL = (p: string, cookie?: string) => req('DELETE', p, { cookie });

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
function note(text: string) {
  notes.push(text);
  console.log(`  ℹ️  ${text}`);
}

/**
 * Records an observed design gap without counting it as a test failure —
 * used for things that need a product decision + migration rather than a fix
 * (e.g. the missing per-company scoping on automation rules).
 */
const gaps: string[] = [];
function gap(id: string, present: boolean, label: string, actual = '') {
  const line = `[${id}] ${label}${actual ? ` — ${actual}` : ''}`;
  if (present) {
    gaps.push(line);
    console.log(`  ⚠️  ${line}`);
  } else {
    console.log(`  ✅ [${id}] لا فجوة: ${label}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Domain query helpers
// ---------------------------------------------------------------------------

type LogDetail = { type: string; ok: boolean; detail: string };

async function logsFor(ruleId: string, bookingId?: string) {
  const list = await prisma.automationLog.findMany({
    where: { ruleId, ...(bookingId ? { bookingId } : {}) },
    orderBy: { createdAt: 'desc' },
  });
  return list.map((l) => ({
    ...l,
    parsed: (Array.isArray(l.detail) ? l.detail : []) as unknown as LogDetail[],
  }));
}

/**
 * Messages carry no rule id, so a rule's message is found by its rendered body.
 * `dispatchMessage` races the real send against an 8s timeout and returns
 * ok:false on timeout while the send continues in the background — so poll the
 * row until it leaves `queued`.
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
      .catch(() => null); // row may have been deleted (our own test rules)
  }
  unlinkSync(STATE_FILE);
  console.log(`  · restored enabled-state for ${state.rules.length} rules`);
}

// ---------------------------------------------------------------------------
// Cleanup — FK-safe order, keys reach rows the ENGINE created too
// ---------------------------------------------------------------------------

async function cleanup() {
  const p = { startsWith: PREFIX };
  await prisma.automationLog.deleteMany({
    where: { OR: [{ bookingId: p }, { ruleName: p }] },
  });
  await prisma.automationRule.deleteMany({
    where: { isSystem: false, OR: [{ id: p }, { name: p }] },
  });
  await prisma.transaction.deleteMany({ where: { bookingId: p } });
  await prisma.payment.deleteMany({ where: { OR: [{ id: p }, { bookingId: p }] } });
  await prisma.message.deleteMany({ where: { bookingId: p } });
  await prisma.notification.deleteMany({ where: { propertyId: p } });
  await prisma.accessCode.deleteMany({ where: { bookingId: p } });
  await prisma.task.deleteMany({
    where: { OR: [{ id: p }, { bookingId: p }, { title: p }] },
  });
  await prisma.booking.deleteMany({ where: { id: p } });
  await prisma.session.deleteMany({ where: { token: p } });
  await prisma.unit.deleteMany({ where: { id: p } });
  await prisma.property.deleteMany({ where: { id: p } });
  await prisma.user.deleteMany({ where: { id: p } });
  await prisma.company.deleteMany({ where: { id: p } });
}

// ---------------------------------------------------------------------------
// Rule helpers
// ---------------------------------------------------------------------------

const PROP_A = `${PREFIX}prop-a`;

async function mkRule(
  id: string,
  trigger: string,
  actions: { type: string; params: Record<string, unknown> }[],
  conditions: Record<string, unknown> = { propertyId: PROP_A },
  offsetHours?: number,
) {
  return prisma.automationRule.create({
    data: {
      id: `${PREFIX}${id}`,
      name: `${PREFIX}${id}`,
      trigger: trigger as never,
      enabled: false,
      isSystem: false,
      offsetHours: offsetHours ?? null,
      actions: actions as unknown as Prisma.InputJsonValue,
      conditions: conditions as unknown as Prisma.InputJsonValue,
    },
  });
}
const enable = (ids: string[]) =>
  prisma.automationRule.updateMany({ where: { id: { in: ids } }, data: { enabled: true } });
const disable = (ids: string[]) =>
  prisma.automationRule.updateMany({ where: { id: { in: ids } }, data: { enabled: false } });

const iso = (d: Date) => d.toISOString();
const day = (n: number) => new Date(Date.now() + n * 86_400_000);
const hrs = (n: number) => new Date(Date.now() + n * 3_600_000);
const dstr = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log(`\n═══ VIORA automation verification — ${BASE} ═══\n`);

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

  // Provider reality check: this run is deliberately against LIVE providers.
  {
    const h = await GET(`/api/health?secret=${encodeURIComponent(process.env.CRON_SECRET ?? '')}`);
    const d = (h.body?.data ?? {}) as {
      messages?: Record<string, { live?: boolean; provider?: string }>;
    };
    const m = d.messages ?? {};
    note(
      `providers: whatsapp=${m.whatsapp?.provider}/live=${m.whatsapp?.live} ` +
        `email=${m.email?.provider}/live=${m.email?.live} sms=${m.sms?.provider}/live=${m.sms?.live}`,
    );
  }

  await snapshotAndDisableRules();

  try {
    // ---------------- Seed ----------------
    console.log('\n--- seeding fixtures ---');
    const opCo = await prisma.company.create({
      data: {
        id: `${PREFIX}op-co`,
        name: 'Autoverify Operator Co',
        type: 'operator',
        status: 'active',
        contactName: 'Autoverify Operator',
        contactEmail: `${PREFIX}op-co@example.com`,
        contactPhone: '0500000021',
      },
    });
    const ownerCo = await prisma.company.create({
      data: {
        id: `${PREFIX}owner-co`,
        name: 'Autoverify Owner Shell',
        type: 'owner',
        status: 'active',
        contactName: 'Autoverify Owner',
        contactEmail: `${PREFIX}owner-co@example.com`,
        contactPhone: '0500000022',
      },
    });
    const opUser = await prisma.user.create({
      data: {
        id: `${PREFIX}op`,
        name: 'Autoverify Operator',
        email: `${PREFIX}op@example.com`,
        phone: '0500000001',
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
        phone: '0500000002',
        role: 'owner',
        companyId: ownerCo.id,
        isActive: true,
      },
    });
    const workerUser = await prisma.user.create({
      data: {
        id: `${PREFIX}worker`,
        name: 'Autoverify Worker',
        email: `${PREFIX}worker@example.com`,
        phone: '0500000003',
        role: 'cleaning_worker',
        companyId: opCo.id,
        isActive: true,
      },
    });
    const propA = await prisma.property.create({
      data: {
        id: PROP_A,
        name: 'Autoverify Property A',
        nameAr: 'عقار التحقق أ',
        address: 'Test',
        city: 'Riyadh',
        type: 'apartment',
        ownerId: ownerUser.id,
        operatorId: opUser.id,
        companyId: opCo.id,
        totalUnits: 1,
      },
    });
    const propB = await prisma.property.create({
      data: {
        id: `${PREFIX}prop-b`,
        name: 'Autoverify Property B',
        nameAr: 'عقار التحقق ب',
        address: 'Test',
        city: 'Riyadh',
        type: 'apartment',
        ownerId: ownerUser.id,
        operatorId: opUser.id,
        companyId: opCo.id,
        totalUnits: 1,
      },
    });
    const unitA = await prisma.unit.create({
      data: {
        id: `${PREFIX}unit-a`,
        propertyId: propA.id,
        unitNumber: '901',
        floor: 9,
        bedrooms: 1,
        bathrooms: 1,
        status: 'available',
        pricePerNight: 100,
      },
    });
    const unitB = await prisma.unit.create({
      data: {
        id: `${PREFIX}unit-b`,
        propertyId: propB.id,
        unitNumber: '902',
        floor: 9,
        bedrooms: 1,
        bathrooms: 1,
        status: 'available',
        pricePerNight: 100,
      },
    });

    const opCookie = await mintCookie(opUser.id);
    const ownerCookie = await mintCookie(ownerUser.id);
    const workerCookie = await mintCookie(workerUser.id);

    /** Direct-DB booking (fires nothing — same bare create channels/inbound.ts uses). */
    async function mkBooking(
      id: string,
      opts: Partial<{
        unitId: string;
        propertyId: string;
        checkIn: Date;
        checkOut: Date;
        status: string;
        smartLockCode: string;
        totalAmount: number;
        source: string;
      }> = {},
    ) {
      return prisma.booking.create({
        data: {
          id: `${PREFIX}${id}`,
          unitId: opts.unitId ?? unitA.id,
          propertyId: opts.propertyId ?? propA.id,
          ownerId: ownerUser.id,
          operatorId: opUser.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          source: (opts.source ?? 'manual') as never,
          status: (opts.status ?? 'confirmed') as never,
          checkIn: opts.checkIn ?? day(20),
          checkOut: opts.checkOut ?? day(22),
          totalAmount: opts.totalAmount ?? 100,
          nightsCount: 2,
          ...(opts.smartLockCode ? { smartLockCode: opts.smartLockCode } : {}),
        },
      });
    }

    // ---------------- Rules ----------------
    console.log('\n--- creating test rules (all disabled, all scoped to property A) ---');
    const R = {
      basic: (await mkRule('r-basic', 'booking_created', [
        {
          type: 'send_message_guest',
          params: {
            channel: 'whatsapp',
            message:
              'تحقق آلي: مرحباً {{guestName}} — وحدة {{unitNumber}} في {{propertyName}}، الدخول {{checkIn}}، الإجمالي {{total}}.',
          },
        },
      ])).id,
      src: (await mkRule(
        'r-src',
        'booking_created',
        [{ type: 'create_notification', params: { message: 'تحقق آلي مصدر: {{guestName}}' } }],
        { source: 'airbnb', propertyId: PROP_A },
      )).id,
      prop: (await mkRule('r-prop', 'booking_created', [
        { type: 'create_notification', params: { message: 'تحقق آلي عقار: {{guestName}}' } },
      ])).id,
      lock: (await mkRule('r-lock', 'booking_checked_in', [
        {
          type: 'send_lock_code',
          params: {
            channel: 'whatsapp',
            message: 'تحقق آلي: كود الدخول لوحدة {{unitNumber}} هو {{lockCode}} — من {{checkIn}}.',
          },
        },
      ])).id,
      // LEGACY FIXTURE ON PURPOSE: `params.type` was dropped when a payment
      // link became one payment for the outstanding balance. Rules saved before
      // that change still carry it, so the action must accept the rule and
      // ignore the key — the link it mints is the full remaining balance.
      payLegacy: (await mkRule('r-paylegacy', 'booking_checked_in', [
        { type: 'send_payment_link', params: { type: 'deposit' } },
      ])).id,
      multi: (await mkRule('r-multi', 'booking_checked_out', [
        {
          type: 'create_cleaning_task',
          params: { title: `${PREFIX}تنظيف وحدة {{unitNumber}}`, priority: 'high' },
        },
        { type: 'create_notification', params: { message: 'تحقق آلي مغادرة: {{guestName}}' } },
        {
          type: 'send_message_cleaning',
          params: {
            channel: 'whatsapp',
            to: GUEST_PHONE,
            message: 'تحقق آلي لشركة النظافة: نظّفوا وحدة {{unitNumber}} في {{propertyName}}.',
          },
        },
      ])).id,
      cancel: (await mkRule('r-cancel', 'booking_cancelled', [
        {
          type: 'send_message_guest',
          params: {
            channel: 'email',
            subject: 'تحقق آلي — إلغاء حجز {{guestName}}',
            message: 'تحقق آلي: أُلغي حجزك في {{propertyName}} وحدة {{unitNumber}} ({{checkIn}}).',
          },
        },
      ])).id,
      dead: (await mkRule('r-dead', 'booking_cancelled', [
        { type: 'create_notification', params: { message: 'يجب ألا تظهر أبداً' } },
      ])).id,
      pay: (await mkRule('r-pay', 'payment_completed', [
        {
          type: 'send_message_guest',
          params: {
            channel: 'whatsapp',
            message: 'تحقق آلي: شكراً {{guestName}}، استلمنا دفعتك لوحدة {{unitNumber}}.',
          },
        },
      ])).id,
      task: (await mkRule('r-task', 'task_completed', [
        {
          type: 'create_maintenance_task',
          params: { title: `${PREFIX}صيانة بعد المهمة`, priority: 'medium' },
        },
      ])).id,
      cronIn: (
        await mkRule(
          'r-cronin',
          'before_checkin',
          [
            {
              type: 'send_lock_code',
              params: {
                channel: 'whatsapp',
                message: 'تحقق آلي مجدول: كود دخولك لوحدة {{unitNumber}} هو {{lockCode}}.',
              },
            },
          ],
          { propertyId: PROP_A },
          5,
        )
      ).id,
      cronOut: (
        await mkRule(
          'r-cronout',
          'before_checkout',
          [
            {
              type: 'send_message_guest',
              params: { channel: 'sms', message: 'تحقق آلي مجدول: موعد مغادرتك {{checkOut}}.' },
            },
          ],
          { propertyId: PROP_A },
          3,
        )
      ).id,
      payCustom: (await mkRule('r-paycustom', 'booking_checked_out', [
        { type: 'send_payment_link', params: { amount: 10 } },
      ])).id,
    };

    // =====================================================================
    // M-META / M-PERM — read-only surface
    // =====================================================================
    console.log('\n--- M-META / M-PERM: metadata + permissions ---');
    {
      const r = await GET('/api/automations/meta', opCookie);
      const d = (r.body?.data ?? {}) as {
        triggers?: { value: string; scheduled?: boolean }[];
        actions?: { type: string }[];
      };
      assert(
        'M-META',
        r.status === 200 && d.triggers?.length === 8 && d.actions?.length === 7,
        'meta يعرض 8 مشغّلات و7 إجراءات',
        `triggers=${d.triggers?.length} actions=${d.actions?.length}`,
      );
      assert(
        'M-META2',
        (d.triggers ?? []).filter((t) => t.scheduled).length === 2,
        'مشغّلان مجدولان (before_checkin/before_checkout)',
      );
    }
    {
      const created = await POST(
        '/api/automations',
        {
          name: `${PREFIX}perm-rule`,
          trigger: 'booking_created',
          actions: [{ type: 'create_notification', params: { message: 'x' } }],
          conditions: {},
        },
        opCookie,
      );
      assert('M-PERM1', created.status === 201, 'operator يستطيع إنشاء قاعدة', `HTTP ${created.status}`);
      const id = (created.body?.data as { id?: string } | undefined)?.id;
      if (id) {
        const d = await DEL(`/api/automations/${id}`, opCookie);
        assert('M-PERM1b', d.status === 200, 'operator يستطيع حذف قاعدته', `HTTP ${d.status}`);
      }
    }
    {
      const r = await GET('/api/automations', ownerCookie);
      assert('M-PERM2a', r.status === 200, 'owner يقرأ القواعد', `HTTP ${r.status}`);
      const w = await POST(
        '/api/automations',
        { name: `${PREFIX}nope`, trigger: 'booking_created', actions: [{ type: 'create_notification', params: {} }] },
        ownerCookie,
      );
      assert('M-PERM2b', w.status === 403, 'owner ممنوع من الكتابة (403)', `HTTP ${w.status}`);
    }
    {
      const r = await GET('/api/automations', workerCookie);
      assert('M-PERM3', r.status === 403, 'العامل ممنوع (403)', `HTTP ${r.status}`);
      const anon = await GET('/api/automations');
      assert('M-PERM4', anon.status === 401, 'بلا جلسة → 401', `HTTP ${anon.status}`);
    }

    // =====================================================================
    // M-SYS — system-rule protections
    // =====================================================================
    console.log('\n--- M-SYS: حماية قواعد النظام ---');
    {
      const before = await prisma.automationRule.findUnique({ where: { id: 'sys_checkout_cleaning' } });
      const r = await PATCH(
        '/api/automations/sys_checkout_cleaning',
        { name: `${PREFIX}hack`, actions: [] },
        opCookie,
      );
      const after = await prisma.automationRule.findUnique({ where: { id: 'sys_checkout_cleaning' } });
      assert(
        'M-SYS1',
        r.status === 200 && after?.name === before?.name && JSON.stringify(after?.actions) === JSON.stringify(before?.actions),
        'PATCH لحقول غير enabled يُتجاهل بصمت (200 والبيانات سليمة)',
        `HTTP ${r.status}, name=${after?.name === before?.name ? 'سليم' : 'تغيّر'}`,
      );
      const t1 = await PATCH('/api/automations/sys_checkout_cleaning', { enabled: true }, opCookie);
      const on = await prisma.automationRule.findUnique({ where: { id: 'sys_checkout_cleaning' } });
      const t2 = await PATCH('/api/automations/sys_checkout_cleaning', { enabled: false }, opCookie);
      const off = await prisma.automationRule.findUnique({ where: { id: 'sys_checkout_cleaning' } });
      assert(
        'M-SYS2',
        t1.status === 200 && on?.enabled === true && t2.status === 200 && off?.enabled === false,
        'تبديل enabled لقاعدة نظام يعمل',
      );
      const d = await DEL('/api/automations/sys_checkout_cleaning', opCookie);
      assert('M-SYS3', d.status === 403, 'حذف قاعدة نظام مرفوض (403)', `HTTP ${d.status} ${d.body?.error ?? ''}`);
    }

    // =====================================================================
    // M-T1 — booking_created + templates + conditions
    // =====================================================================
    console.log('\n--- M-T1: booking_created (واتساب حقيقي) + الشروط ---');
    await enable([R.basic, R.src, R.prop]);
    const b1 = `${PREFIX}b1`;
    const b10 = `${PREFIX}b10`;
    const b11 = `${PREFIX}b11`;
    {
      const r = await POST(
        '/api/bookings',
        {
          id: b1,
          unitId: unitA.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(10)),
          checkOut: iso(day(12)),
          source: 'manual',
          totalAmount: 100,
        },
        opCookie,
      );
      assert('M-T1-post', r.status === 201, 'إنشاء حجز عبر API', `HTTP ${r.status} ${r.body?.error ?? ''}`);
    }
    {
      const r = await POST(
        '/api/bookings',
        {
          id: b10,
          unitId: unitA.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(14)),
          checkOut: iso(day(16)),
          source: 'airbnb',
          totalAmount: 100,
        },
        opCookie,
      );
      assert('M-T1-post2', r.status === 201, 'إنشاء حجز airbnb عبر API', `HTTP ${r.status}`);
    }
    {
      const r = await POST(
        '/api/bookings',
        {
          id: b11,
          unitId: unitB.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(10)),
          checkOut: iso(day(12)),
          source: 'manual',
          totalAmount: 100,
        },
        opCookie,
      );
      assert('M-T1-post3', r.status === 201, 'إنشاء حجز على العقار ب', `HTTP ${r.status}`);
    }
    await disable([R.basic, R.src, R.prop]);
    {
      const l = await logsFor(R.basic, b1);
      const msg = await messageByBody(b1, 'تحقق آلي: مرحباً');
      const rendered = msg?.body ?? '';
      assert('M-T1', l.length === 1 && l[0].success, 'قاعدة booking_created عملت وسُجّلت بنجاح', l[0]?.summary ?? 'لا سجل');
      assert(
        'M-T1-tpl',
        rendered.includes('901') &&
          rendered.includes('عقار التحقق أ') &&
          rendered.includes(dstr(day(10))) &&
          rendered.includes('100') &&
          !rendered.includes('{{'),
        'القالب رُكّب بالكامل (وحدة/عقار/تاريخ/مبلغ، بلا متغيرات متبقية)',
        rendered.slice(0, 90),
      );
      assert(
        'M-T1-wa',
        msg?.channel === 'whatsapp' && msg?.status === 'sent',
        'رسالة واتساب حقيقية أُرسلت للضيف',
        `channel=${msg?.channel} status=${msg?.status} provider=${msg?.provider} err=${msg?.error ?? '-'}`,
      );
      const srcLogs = await logsFor(R.src);
      assert(
        'M-T1b',
        srcLogs.length === 1 && srcLogs[0].bookingId === b10,
        'شرط source طابق حجز airbnb فقط',
        `logs=${srcLogs.length} booking=${srcLogs[0]?.bookingId ?? '-'}`,
      );
      const propLogs = await logsFor(R.prop);
      const propIds = propLogs.map((x) => x.bookingId).sort();
      assert(
        'M-T1c',
        propLogs.length === 2 && !propIds.includes(b11),
        'شرط propertyId طابق عقار أ فقط (لا سجل للعقار ب)',
        `bookings=${propIds.join(',')}`,
      );
    }

    // =====================================================================
    // M-T2 / M-T3 — checked_in: lock code + payment link (Tap حقيقي)
    // =====================================================================
    console.log('\n--- M-T2/M-T3: booking_checked_in (كود القفل + رابط Tap حقيقي) ---');
    const b2 = (await mkBooking('b2', { smartLockCode: '4321', totalAmount: 100, checkIn: day(20), checkOut: day(22) })).id;
    await enable([R.lock, R.payLegacy]);
    {
      const r = await PATCH(`/api/bookings/${b2}`, { status: 'checked_in' }, opCookie);
      assert('M-T2-patch', r.status === 200, 'تسجيل دخول الضيف عبر API', `HTTP ${r.status} ${r.body?.error ?? ''}`);
    }
    await disable([R.lock, R.payLegacy]);
    {
      const l = await logsFor(R.lock, b2);
      const msg = await messageByBody(b2, 'كود الدخول لوحدة');
      assert('M-T2', l.length === 1 && l[0].success, 'send_lock_code نجح', l[0]?.summary ?? 'لا سجل');
      assert(
        'M-T2-wa',
        !!msg && msg.body.includes('4321') && msg.channel === 'whatsapp' && msg.status === 'sent',
        'واتساب بكود القفل 4321 أُرسل فعلياً',
        `status=${msg?.status} provider=${msg?.provider}`,
      );
      const pl = await logsFor(R.payLegacy, b2);
      const payment = await prisma.payment.findFirst({ where: { bookingId: b2 } });
      assert(
        'M-T3',
        pl.length === 1 && pl[0].success,
        'send_payment_link نجح (قاعدة قديمة تحمل params.type)',
        pl[0]?.summary ?? 'لا سجل',
      );
      assert(
        'M-T3-row',
        payment?.amount === 10000 && payment?.type === 'full' && !!payment?.url,
        'صف دفع بكامل الرصيد المستحق (10000 هللة) بنوع full مع رابط — params.type القديم مُتجاهَل',
        `amount=${payment?.amount} type=${payment?.type} provider=${payment?.provider} url=${payment?.url ? 'موجود' : 'غائب'}`,
      );
      if (payment?.url) note(`رابط Tap الحقيقي (غير مدفوع): ${payment.url}`);
    }

    // =====================================================================
    // M-T4 — checked_out multi-action (3 إجراءات) + F7'/F9
    // =====================================================================
    console.log('\n--- M-T4: booking_checked_out متعدد الإجراءات ---');
    const b3 = (await mkBooking('b3', { checkIn: day(24), checkOut: day(26) })).id;
    await enable([R.multi]);
    {
      const r = await PATCH(`/api/bookings/${b3}`, { status: 'checked_out' }, opCookie);
      assert('M-T4-patch', r.status === 200, 'تسجيل مغادرة عبر API', `HTTP ${r.status}`);
    }
    await disable([R.multi]);
    {
      const l = await logsFor(R.multi, b3);
      const d = l[0]?.parsed ?? [];
      assert('M-T4', l.length === 1 && d.length === 3, 'قاعدة بثلاثة إجراءات سجّلت 3 تفاصيل', `تفاصيل=${d.length}`);
      const taskDetail = d.find((x) => x.type === 'create_cleaning_task');
      const ruleTask = await prisma.task.findFirst({
        where: { bookingId: b3, type: 'cleaning', title: { startsWith: PREFIX } },
      });
      assert(
        'M-T4-task',
        !!ruleTask && taskDetail?.ok === true,
        'إجراء إنشاء مهمة النظافة نجح',
        `detail="${taskDetail?.detail ?? '-'}" task=${ruleTask ? 'أُنشئت' : 'غائبة'}`,
      );
      if (ruleTask) {
        assert(
          'M-T4-company',
          ruleTask.companyId === opCo.id,
          'مهمة القاعدة تحمل companyId (نطاق المشغّل)',
          `companyId=${ruleTask.companyId ?? 'null'}`,
        );
        assert(
          'M-T4-title',
          ruleTask.title.includes('901'),
          'عنوان المهمة رُكّب من القالب',
          ruleTask.title,
        );
      }
      const notif = await prisma.notification.findFirst({
        where: { propertyId: propA.id, messageAr: { contains: 'تحقق آلي مغادرة' } },
      });
      assert(
        'M-T4-notif',
        !!notif && notif.audience === 'company' && notif.companyId === opCo.id,
        'إشعار داخلي بنطاق الشركة',
        `audience=${notif?.audience} company=${notif?.companyId ?? 'null'}`,
      );
      const cleanMsg = await messageByBody(b3, 'تحقق آلي لشركة النظافة');
      assert(
        'M-T4-clean',
        cleanMsg?.status === 'sent' && cleanMsg?.channel === 'whatsapp',
        'إشعار واتساب لشركة النظافة أُرسل فعلياً',
        `status=${cleanMsg?.status} provider=${cleanMsg?.provider}`,
      );
    }

    // M-T4b — the built-in checkout cleaning task (no rules at all)
    console.log('\n--- M-T4b: المسار الثابت لمهمة النظافة عند الخروج ---');
    const b12 = (await mkBooking('b12', { checkIn: day(44), checkOut: day(46) })).id;
    {
      const r = await PATCH(`/api/bookings/${b12}`, { status: 'checked_out' }, opCookie);
      assert('M-T4b-patch', r.status === 200, 'مغادرة بلا أي قاعدة مفعّلة', `HTTP ${r.status}`);
      const logs = await prisma.automationLog.count({ where: { bookingId: b12 } });
      const task = await prisma.task.findFirst({ where: { bookingId: b12, type: 'cleaning' } });
      assert('M-T4b-nolog', logs === 0, 'لا سجلات أتمتة (لا قواعد مفعّلة)', `logs=${logs}`);
      assert(
        'M-T4b',
        !!task && task.companyId === opCo.id,
        'المسار الثابت أنشأ مهمة النظافة بـ companyId صحيح',
        task ? `companyId=${task.companyId ?? 'null'}` : 'لم تُنشأ مهمة إطلاقاً',
      );
    }

    // =====================================================================
    // M-T5 — cancelled: email حقيقي + قاعدة معطّلة لا تعمل + إبطال رابط الدفع
    // =====================================================================
    console.log('\n--- M-T5: booking_cancelled (إيميل حقيقي + إبطال رابط الدفع) ---');
    await enable([R.cancel]); // R.dead stays disabled on purpose
    {
      const r = await PATCH(`/api/bookings/${b2}`, { status: 'cancelled' }, opCookie);
      assert('M-T5-patch', r.status === 200, 'إلغاء الحجز عبر API', `HTTP ${r.status}`);
    }
    await disable([R.cancel]);
    {
      const l = await logsFor(R.cancel, b2);
      const dead = await logsFor(R.dead);
      const msg = await messageByBody(b2, 'تحقق آلي: أُلغي حجزك');
      assert('M-T5', l.length === 1 && l[0].success, 'قاعدة الإلغاء عملت', l[0]?.summary ?? 'لا سجل');
      assert(
        'M-T5-email',
        msg?.channel === 'email' && msg?.status === 'sent',
        'إيميل إلغاء حقيقي أُرسل',
        `status=${msg?.status} provider=${msg?.provider} to=${msg?.to}`,
      );
      assert('M-T5-dead', dead.length === 0, 'القاعدة المعطّلة لم تعمل', `logs=${dead.length}`);
      const pay = await prisma.payment.findFirst({ where: { bookingId: b2 } });
      assert(
        'M-T5-void',
        pay?.status !== 'initiated',
        'رابط الدفع غير المدفوع أُبطل مع الإلغاء',
        `status=${pay?.status}`,
      );
    }

    // =====================================================================
    // M-T6 — فشل متوقع + نوع إجراء مجهول (F5)
    // =====================================================================
    console.log('\n--- M-T6: مسارات الفشل (لا كود قفل + إجراء مجهول) ---');
    const b5 = (await mkBooking('b5', { checkIn: day(32), checkOut: day(34) })).id;
    let unknownRuleId: string | null = null;
    {
      const r = await POST(
        '/api/automations',
        {
          name: `${PREFIX}unknown-action`,
          trigger: 'booking_checked_in',
          actions: [{ type: 'bogus_action_does_not_exist', params: {} }],
          conditions: { propertyId: PROP_A },
        },
        opCookie,
      );
      unknownRuleId = (r.body?.data as { id?: string } | undefined)?.id ?? null;
      assert(
        'M-T6-validate',
        r.status === 400,
        'POST يرفض نوع إجراء غير معروف (تحقق خادمي)',
        `HTTP ${r.status} ${r.body?.error ?? ''}`,
      );
    }
    await enable([R.lock, ...(unknownRuleId ? [unknownRuleId] : [])]);
    {
      const r = await PATCH(`/api/bookings/${b5}`, { status: 'checked_in' }, opCookie);
      assert('M-T6-patch', r.status === 200, 'تسجيل دخول لحجز بلا كود قفل', `HTTP ${r.status}`);
    }
    await disable([R.lock, ...(unknownRuleId ? [unknownRuleId] : [])]);
    {
      const l = await logsFor(R.lock, b5);
      assert(
        'M-T6',
        l.length === 1 && !l[0].success && (l[0].parsed[0]?.detail ?? '').includes('لا يوجد كود قفل'),
        'فشل إرسال كود القفل سُجّل بوضوح',
        l[0]?.summary ?? 'لا سجل',
      );
      if (unknownRuleId) {
        const u = await logsFor(unknownRuleId, b5);
        assert(
          'M-T6-unknown',
          u.length === 1 && !u[0].success && u[0].parsed[0]?.detail === 'إجراء غير معروف',
          'الإجراء المجهول سُجّل كـ«إجراء غير معروف»',
          u[0]?.summary ?? 'لا سجل',
        );
      }
    }

    // =====================================================================
    // M-P1 / M-P2 — payment link variants
    // =====================================================================
    console.log('\n--- M-P1/M-P2: مبلغ مخصص + nothing_to_charge ---');
    const b13 = (await mkBooking('b13', { checkIn: day(48), checkOut: day(50), totalAmount: 100 })).id;
    await enable([R.payCustom]);
    {
      const r = await PATCH(`/api/bookings/${b13}`, { status: 'checked_out' }, opCookie);
      assert('M-P1-patch', r.status === 200, 'مغادرة لتشغيل رابط دفع مخصص', `HTTP ${r.status}`);
    }
    await disable([R.payCustom]);
    {
      const pay = await prisma.payment.findFirst({ where: { bookingId: b13 } });
      const l = await logsFor(R.payCustom, b13);
      assert(
        'M-P1',
        pay?.amount === 1000 && pay?.type === 'custom',
        'رابط دفع بمبلغ مخصص 10 ر.س = 1000 هللة',
        `amount=${pay?.amount} type=${pay?.type} log=${l[0]?.summary ?? '-'}`,
      );
    }
    const b14 = (await mkBooking('b14', { checkIn: day(52), checkOut: day(54), totalAmount: 0 })).id;
    await enable([R.payLegacy]);
    {
      await PATCH(`/api/bookings/${b14}`, { status: 'checked_in' }, opCookie);
    }
    await disable([R.payLegacy]);
    {
      const l = await logsFor(R.payLegacy, b14);
      const pay = await prisma.payment.findFirst({ where: { bookingId: b14 } });
      assert(
        'M-P2',
        l.length === 1 && !l[0].success && !pay,
        'حجز بمبلغ 0 → فشل مفهوم بلا صف دفع',
        `${l[0]?.summary ?? 'لا سجل'} | payment=${pay ? 'موجود' : 'لا شيء'}`,
      );
    }

    // =====================================================================
    // M-T7 — payment_completed عبر webhook موقّع فعلياً
    // =====================================================================
    console.log('\n--- M-T7: payment_completed عبر webhook Tap موقّع ---');
    const b6 = (await mkBooking('b6', { checkIn: day(36), checkOut: day(38), totalAmount: 100 })).id;
    const providerChargeId = `chg_autoverify_${randomBytes(6).toString('hex')}`;
    // Seeded straight through Prisma with the historical `type: 'deposit'` and a
    // partial amount ON PURPOSE: the app no longer mints links that way, but
    // rows written before the single-payment change still look like this and
    // must still settle, book revenue and fire payment_completed.
    await prisma.payment.create({
      data: {
        id: `${PREFIX}pay-1`,
        amount: 2500,
        currency: 'SAR',
        description: 'Autoverify payment',
        status: 'initiated',
        type: 'deposit',
        provider: 'tap',
        providerId: providerChargeId,
        bookingId: b6,
      },
    });
    await enable([R.pay]);
    {
      // Build the exact payload+signature Tap would send for a captured charge.
      const created = String(Date.now());
      const payload = {
        id: providerChargeId,
        amount: 25.0,
        currency: 'SAR',
        status: 'CAPTURED',
        reference: { gateway: '', payment: '' },
        transaction: { created },
      };
      const toHash =
        `x_id${payload.id}x_amount${payload.amount.toFixed(2)}x_currency${payload.currency}` +
        `x_gateway_reference${payload.reference.gateway}` +
        `x_payment_reference${payload.reference.payment}` +
        `x_status${payload.status}` +
        `x_created${created}`;
      const hash = createHmac('sha256', process.env.TAP_SECRET_KEY ?? '').update(toHash).digest('hex');
      const r = await req('POST', '/api/payments/webhook', {
        body: payload,
        headers: { hashstring: hash },
      });
      assert('M-T7-hook', r.status === 200, 'webhook موقّع قُبل', `HTTP ${r.status} ${r.body?.error ?? ''}`);
      const bad = await req('POST', '/api/payments/webhook', {
        body: payload,
        headers: { hashstring: 'deadbeef' },
      });
      assert('M-T7-auth', bad.status === 401, 'webhook بتوقيع خاطئ مرفوض (401)', `HTTP ${bad.status}`);
    }
    {
      const pay = await prisma.payment.findUnique({ where: { id: `${PREFIX}pay-1` } });
      const l = await logsFor(R.pay, b6);
      const msg = await messageByBody(b6, 'استلمنا دفعتك');
      const tx = await prisma.transaction.findFirst({ where: { bookingId: b6 } });
      assert('M-T7-paid', pay?.status === 'paid', 'الدفعة صارت paid', `status=${pay?.status}`);
      assert('M-T7', l.length === 1 && l[0].success, 'قاعدة payment_completed عملت', l[0]?.summary ?? 'لا سجل');
      assert('M-T7-tx', !!tx, 'صف إيراد (Transaction) أُنشئ بالتسوية', tx ? `amount=${tx.amount}` : 'غائب');
      assert(
        'M-T7-wa',
        msg?.status === 'sent' && msg?.channel === 'whatsapp',
        'واتساب تأكيد الدفع أُرسل فعلياً',
        `status=${msg?.status}`,
      );
      // idempotency: replay the same webhook
      const created2 = String(Date.now());
      const payload2 = {
        id: providerChargeId,
        amount: 25.0,
        currency: 'SAR',
        status: 'CAPTURED',
        reference: { gateway: '', payment: '' },
        transaction: { created: created2 },
      };
      const toHash2 =
        `x_id${payload2.id}x_amount${payload2.amount.toFixed(2)}x_currency${payload2.currency}` +
        `x_gateway_reference` +
        `x_payment_reference` +
        `x_status${payload2.status}` +
        `x_created${created2}`;
      const hash2 = createHmac('sha256', process.env.TAP_SECRET_KEY ?? '').update(toHash2).digest('hex');
      await req('POST', '/api/payments/webhook', { body: payload2, headers: { hashstring: hash2 } });
      const l2 = await logsFor(R.pay, b6);
      assert('M-T7-idem', l2.length === 1, 'إعادة إرسال الـ webhook لا تكرّر التنفيذ', `logs=${l2.length}`);
    }
    await disable([R.pay]);

    // =====================================================================
    // M-T8 — task_completed
    // =====================================================================
    console.log('\n--- M-T8: task_completed ---');
    const b7 = (await mkBooking('b7', { checkIn: day(40), checkOut: day(42) })).id;
    await prisma.task.create({
      data: {
        id: `${PREFIX}task-1`,
        type: 'general',
        unitId: unitA.id,
        propertyId: propA.id,
        bookingId: b7,
        companyId: opCo.id,
        status: 'new',
        priority: 'medium',
        title: `${PREFIX}مهمة عامة`,
        createdBy: opUser.id,
        scheduledDate: new Date(),
      },
    });
    await prisma.task.create({
      data: {
        id: `${PREFIX}task-2`,
        type: 'cleaning',
        unitId: unitA.id,
        propertyId: propA.id,
        companyId: opCo.id,
        status: 'new',
        priority: 'medium',
        title: `${PREFIX}مهمة نظافة بلا صور`,
        createdBy: opUser.id,
        scheduledDate: new Date(),
      },
    });
    await enable([R.task]);
    {
      const r = await PATCH(`/api/tasks/${PREFIX}task-1`, { status: 'completed' }, opCookie);
      assert('M-T8-patch', r.status === 200, 'إكمال المهمة عبر API', `HTTP ${r.status} ${r.body?.error ?? ''}`);
    }
    await disable([R.task]);
    {
      const l = await logsFor(R.task, b7);
      const mt = await prisma.task.findFirst({
        where: { bookingId: b7, type: 'maintenance' },
      });
      assert('M-T8', l.length === 1 && l[0].success, 'قاعدة task_completed عملت', l[0]?.summary ?? 'لا سجل');
      assert(
        'M-T8-task',
        !!mt && mt.priority === 'medium',
        'مهمة صيانة جديدة أُنشئت بالأتمتة',
        mt ? `id=${mt.id} priority=${mt.priority} company=${mt.companyId ?? 'null'}` : 'غائبة',
      );
    }
    {
      const r = await PATCH(`/api/tasks/${PREFIX}task-2`, { status: 'completed' }, opCookie);
      assert(
        'M-T8b',
        r.status === 422,
        'حارس الصور يمنع إغلاق مهمة نظافة بلا صور (422)',
        `HTTP ${r.status} ${r.body?.error ?? ''}`,
      );
    }

    // =====================================================================
    // M-T9..M-T12 — scheduled triggers via cron
    // =====================================================================
    console.log('\n--- M-T9..M-T12: المشغّلات المجدولة (cron) ---');
    const b8 = (await mkBooking('b8', {
      checkIn: hrs(5),
      checkOut: day(1),
      smartLockCode: '8888',
      status: 'confirmed',
    })).id;
    const b9 = (await mkBooking('b9', {
      checkIn: day(-1),
      checkOut: hrs(3),
      status: 'checked_in',
    })).id;
    const secret = process.env.CRON_SECRET ?? '';
    {
      const noAuth = await GET('/api/automations/cron');
      assert('M-T12', noAuth.status === 401, 'cron بلا secret مرفوض (401)', `HTTP ${noAuth.status}`);
    }
    await enable([R.cronIn, R.cronOut]);
    {
      const r = await GET(`/api/automations/cron?secret=${encodeURIComponent(secret)}&windowMin=45`);
      const d = (r.body?.data ?? {}) as { fired?: number; checkedRules?: number };
      assert('M-T9-call', r.status === 200, 'نداء cron نجح', `HTTP ${r.status} fired=${d.fired}`);
      const li = await logsFor(R.cronIn, b8);
      const msg = await messageByBody(b8, 'كود دخولك لوحدة');
      assert('M-T9', li.length === 1 && li[0].success, 'before_checkin عمل داخل النافذة', li[0]?.summary ?? 'لا سجل');
      assert(
        'M-T9-wa',
        !!msg && msg.body.includes('8888') && msg.status === 'sent',
        'واتساب مجدول بكود القفل 8888 أُرسل',
        `status=${msg?.status}`,
      );
      const lo = await logsFor(R.cronOut, b9);
      assert('M-T10', lo.length === 1 && lo[0].success, 'before_checkout عمل داخل النافذة', lo[0]?.summary ?? 'لا سجل');
      // idempotency
      await GET(`/api/automations/cron?secret=${encodeURIComponent(secret)}&windowMin=45`);
      const li2 = await logsFor(R.cronIn, b8);
      const lo2 = await logsFor(R.cronOut, b9);
      assert(
        'M-T11',
        li2.length === 1 && lo2.length === 1,
        'نداء cron ثانٍ لا يكرّر التنفيذ (حارس 24 ساعة)',
        `checkin=${li2.length} checkout=${lo2.length}`,
      );
    }
    await disable([R.cronIn, R.cronOut]);

    // =====================================================================
    // M-SYSLIVE — a shipped system rule, end to end
    // =====================================================================
    console.log('\n--- M-SYSLIVE: القاعدة الجاهزة «خروج الضيف ← مهمة نظافة» ---');
    const b15 = (await mkBooking('b15', { checkIn: day(56), checkOut: day(58) })).id;
    await prisma.automationRule.update({ where: { id: 'sys_checkout_cleaning' }, data: { enabled: true } });
    {
      const r = await PATCH(`/api/bookings/${b15}`, { status: 'checked_out' }, opCookie);
      assert('M-SYSLIVE-patch', r.status === 200, 'مغادرة مع تفعيل القاعدة الجاهزة', `HTTP ${r.status}`);
      const l = await logsFor('sys_checkout_cleaning', b15);
      const d = l[0]?.parsed ?? [];
      assert(
        'M-SYSLIVE',
        l.length === 1 && l[0].success,
        'القاعدة الجاهزة نُفّذت بنجاح كاملاً',
        `${l[0]?.summary ?? 'لا سجل'} | تفاصيل=${d.map((x) => `${x.type}:${x.ok}`).join(' ')}`,
      );
      const task = await prisma.task.findFirst({ where: { bookingId: b15, type: 'cleaning' } });
      assert('M-SYSLIVE-task', !!task, 'مهمة نظافة أُنشئت فعلاً', task ? `id=${task.id}` : 'غائبة');
    }
    await prisma.automationRule.update({ where: { id: 'sys_checkout_cleaning' }, data: { enabled: false } });

    // =====================================================================
    // M-CH1 — a booking arriving from a channel (Airbnb/Booking.com) fires
    // the engine too. Runs in-process against the same importer the webhook
    // and the iCal sync both call.
    // =====================================================================
    console.log('\n--- M-CH1: حجز وارد من قناة خارجية يشغّل الأتمتة ---');
    await enable([R.prop]);
    {
      const res = await processInboundBooking({
        unitId: unitA.id,
        externalUid: `${PREFIX}ical-uid-1`,
        source: 'airbnb',
        guestName: 'ضيف قناة',
        guestPhone: GUEST_PHONE,
        guestEmail: GUEST_EMAIL,
        checkIn: dstr(day(60)),
        checkOut: dstr(day(62)),
        event: 'created',
        totalAmount: 100,
      });
      assert('M-CH1-import', res.ok && res.action === 'created', 'استيراد حجز القناة نجح', `${res.action}: ${res.message}`);
      const logs = res.bookingId
        ? await prisma.automationLog.findMany({ where: { bookingId: res.bookingId, ruleId: R.prop } })
        : [];
      assert(
        'M-CH1',
        logs.length === 1 && logs[0].success,
        'حجوزات القنوات تشغّل booking_created مثل الحجوزات اليدوية',
        logs[0]?.summary ?? 'لا سجل',
      );
      if (res.bookingId) {
        await prisma.automationLog.deleteMany({ where: { bookingId: res.bookingId } });
        await prisma.notification.deleteMany({ where: { propertyId: propA.id } });
        await prisma.message.deleteMany({ where: { bookingId: res.bookingId } });
        await prisma.booking.delete({ where: { id: res.bookingId } }).catch(() => null);
      }
    }
    await disable([R.prop]);

    // =====================================================================
    // M-F1 / M-LOG1 — tenant scoping + logs filter
    // =====================================================================
    console.log('\n--- M-F1/M-LOG1: العزل بين الشركات + فلترة السجلات ---');
    {
      const asOwner = await GET('/api/automations', ownerCookie);
      const list = ((asOwner.body?.data ?? []) as { id: string }[]) ?? [];
      const mine = list.filter((x) => x.id.startsWith(PREFIX)).length;
      gap(
        'M-F1',
        mine > 0,
        'قواعد الأتمتة غير معزولة بين الشركات (يحتاج companyId + migration — قرار منتج)',
        `مستخدم من شركة أخرى يرى ${mine} من قواعد المشغّل`,
      );
    }
    {
      const r = await GET(`/api/automations/logs?ruleId=${R.multi}`, opCookie);
      const list = ((r.body?.data ?? []) as { ruleId: string }[]) ?? [];
      assert(
        'M-LOG1',
        r.status === 200 && list.length > 0 && list.every((x) => x.ruleId === R.multi),
        'فلترة السجلات بـ ruleId تعمل',
        `rows=${list.length}`,
      );
    }

    // ---------------- Report ----------------
    console.log('\n═══════════════ النتيجة ═══════════════');
    for (const r of rows) {
      console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.id.padEnd(16)} | ${r.label}${r.actual ? ` — ${r.actual}` : ''}`);
    }
    console.log(`\n✅ ${pass} نجح   ❌ ${fail} فشل`);
    if (gaps.length) {
      console.log('\nفجوات موثّقة (قرارات منتج، ليست فشل اختبار):');
      for (const g of gaps) console.log(`  ⚠️  ${g}`);
    }
    if (notes.length) {
      console.log('\nملاحظات:');
      for (const n of notes) console.log(`  · ${n}`);
    }
    if (MODE_KEEP) {
      console.log('\n--keep: البيانات باقية لجولة الواجهة. للتنظيف لاحقاً:');
      console.log('  npx tsx --env-file=.env scripts/verify-automations.ts --cleanup');
      console.log(`\nكوكي المشغّل: ${opCookie}`);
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
