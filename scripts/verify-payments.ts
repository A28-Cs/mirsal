// VIORA — live end-to-end verification of the PAYMENTS & PAYMENT-LINKS module
// (src/lib/payments/* + /api/payments/* + every surface that creates, mutates,
// sends or consumes a payment).
//
// A "payment link" IS a Payment row (url + providerId) — there is no separate
// model — so this one script covers link creation, delivery, provider refresh,
// the signed webhook lifecycle, settlement, voiding, the deletion guard, manual
// cash, overpayment, expiry, tenant isolation, the send_payment_link automation
// and the public subscription charge.
//
// Self-contained and self-cleaning: every row it creates is prefixed
// `payverify-` (rows created indirectly BY the app are reachable through a
// prefixed bookingId / propertyId / companyId / sourcePaymentId), cleanup runs
// at start AND in a `finally`, and the enabled-state of every pre-existing
// automation rule is snapshotted to a state file and restored — so a crashed
// run can be repaired with `--cleanup` alone.
//
// Usage:
//   1. Start the dev server (launch config `viora-backend`, port 3000 — set
//      VERIFY_BASE_URL if elsewhere).
//   2. npx tsx --env-file=.env scripts/verify-payments.ts
//        --keep      run the matrix but skip the final cleanup (for the UI pass)
//        --cleanup   cleanup + restore only (crash recovery / after the UI pass)
//
// ⚠️ LIVE TAP KEY BY DESIGN. This repo's .env carries a real sk_live_ key and
// the user explicitly asked for the links to be created for real. Creating a
// link moves no money; the links here are small (5–20 SAR), are never given to
// anyone, and are cancelled/cleaned at the end. The two scenarios that really
// send SMS/email address the app owner's OWN phone/email — never a third party.
// "Guest paid" is always simulated through a SIGNED webhook, never by paying.
//
// Never run this at the same time as verify-automations.ts — both snapshot and
// disable every automation rule.

import { createHmac, randomBytes } from 'node:crypto';
import { writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'payverify-';
const STATE_FILE = join(tmpdir(), 'viora-payverify-state.json');

// The real recipient for the two live sends in this run (the app owner's own
// contact details, same as verify-automations.ts).
const GUEST_PHONE = '+201275146957';
const GUEST_EMAIL = 'ahmed.28.cs.0x6@gmail.com';

const MODE_CLEANUP = process.argv.includes('--cleanup');
const MODE_KEEP = process.argv.includes('--keep');

// Every test booking is 20 SAR => 2000 halalas. A payment link is always ONE
// payment for the outstanding balance, so 2000 is what a fresh link collects.
// PARTIAL_MINOR (5 SAR) is the "some of it was already paid" amount used by the
// seeded/legacy rows and by the webhook simulations.
const BOOKING_TOTAL = 20;
const TOTAL_MINOR = BOOKING_TOTAL * 100;
const PARTIAL_MINOR = 500;

const PROP_A = `${PREFIX}prop-a`;
const PROP_C = `${PREFIX}prop-c`;

// Session minting (same construction as src/lib/auth/session.ts)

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

// HTTP helpers

interface Res {
  status: number;
  body: { ok?: boolean; data?: unknown; error?: string; details?: unknown } | null;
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

// Assertions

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
 * Records an observed design gap without counting it as a test failure — for
 * things that need a product decision or a gateway capability we don't have
 * (e.g. Tap cannot cancel a hosted `chg_` link in charge mode).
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

// Domain query helpers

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
 * Messages carry no payment id, so a link's message is found by its rendered
 * body. `dispatchMessage` races the real send against an 8s timeout and leaves
 * the row `queued` while the send finishes in the background — so poll it.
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

const payments = (bookingId: string) =>
  prisma.payment.findMany({ where: { bookingId }, orderBy: { createdAt: 'desc' } });

/** The Payment row a POST /api/payments response refers to. */
async function paymentById(id: string | undefined) {
  if (!id) return null;
  return prisma.payment.findUnique({ where: { id } });
}
const bodyId = (r: Res) => (r.body?.data as { id?: string } | undefined)?.id;

// Tap webhook forgery (the exact preimage TapProvider.expectedHash rebuilds)

/**
 * POST a webhook to /api/payments/webhook signed the way Tap signs a charge
 * callback. This is how "the guest paid" is simulated without any money
 * moving — the signature is real, only the sender is us.
 */
async function postSignedWebhook(
  providerId: string,
  status: 'CAPTURED' | 'FAILED',
  amountMajor: number,
  opts: { badSignature?: boolean } = {},
) {
  const created = String(Date.now());
  const payload = {
    id: providerId,
    amount: amountMajor,
    currency: 'SAR',
    status,
    reference: { gateway: '', payment: '' },
    transaction: { created },
  };
  const toHash =
    `x_id${payload.id}x_amount${payload.amount.toFixed(2)}x_currency${payload.currency}` +
    `x_gateway_reference${payload.reference.gateway}` +
    `x_payment_reference${payload.reference.payment}` +
    `x_status${payload.status}` +
    `x_created${created}`;
  const hash = createHmac('sha256', process.env.TAP_SECRET_KEY ?? '')
    .update(toHash)
    .digest('hex');
  return req('POST', '/api/payments/webhook', {
    body: payload,
    headers: { hashstring: opts.badSignature ? 'deadbeef' : hash },
  });
}

// State snapshot (rule enabled-flags) — survives a crash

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

// Cleanup — FK-safe order, keys reach rows the APP created too

async function cleanup() {
  const p = { startsWith: PREFIX };
  await prisma.automationLog.deleteMany({ where: { OR: [{ bookingId: p }, { ruleName: p }] } });
  await prisma.automationRule.deleteMany({
    where: { isSystem: false, OR: [{ id: p }, { name: p }] },
  });
  // sourcePaymentId also reaches the transaction whose booking was force-deleted
  // (the FK is ON DELETE SET NULL, so bookingId is null by then).
  await prisma.transaction.deleteMany({
    where: {
      OR: [{ bookingId: p }, { sourcePaymentId: p }, { description: { contains: 'payverify' } }],
    },
  });
  // companyId reaches the subscription payment, whose own id is a cuid.
  await prisma.payment.deleteMany({
    where: { OR: [{ id: p }, { bookingId: p }, { companyId: p }] },
  });
  await prisma.message.deleteMany({ where: { bookingId: p } });
  await prisma.notification.deleteMany({
    where: { OR: [{ propertyId: p }, { companyId: p }, { userId: p }] },
  });
  await prisma.accessCode.deleteMany({ where: { bookingId: p } });
  await prisma.task.deleteMany({ where: { OR: [{ id: p }, { bookingId: p }, { title: p }] } });
  await prisma.booking.deleteMany({ where: { id: p } });
  await prisma.session.deleteMany({ where: { token: p } });
  await prisma.transfer.deleteMany({ where: { OR: [{ id: p }, { companyId: p }] } });
  await prisma.blockedPartner.deleteMany({
    where: { OR: [{ id: p }, { blockerCompanyId: p }] },
  });
  await prisma.subscription.deleteMany({ where: { companyId: p } });
  await prisma.unit.deleteMany({ where: { id: p } });
  await prisma.property.deleteMany({ where: { id: p } });
  // email prefix as well: activateCompany could otherwise leave a cuid-id user.
  await prisma.user.deleteMany({ where: { OR: [{ id: p }, { email: p }] } });
  await prisma.company.deleteMany({ where: { id: p } });
  await prisma.plan.deleteMany({ where: { OR: [{ id: p }, { slug: p }] } });
}

// Rule helpers

async function mkRule(
  id: string,
  trigger: string,
  actions: { type: string; params: Record<string, unknown> }[],
  conditions: Record<string, unknown> = { propertyId: PROP_A },
) {
  return prisma.automationRule.create({
    data: {
      id: `${PREFIX}${id}`,
      name: `${PREFIX}${id}`,
      trigger: trigger as never,
      enabled: false,
      isSystem: false,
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

// Main

async function main() {
  console.log(`\n═══ VIORA payments verification — ${BASE} ═══\n`);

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

  let emailLive = false;
  {
    const h = await GET(`/api/health?secret=${encodeURIComponent(process.env.CRON_SECRET ?? '')}`);
    const d = (h.body?.data ?? {}) as {
      messages?: Record<string, { live?: boolean; provider?: string }>;
      payments?: { provider?: string; live?: boolean; liveKey?: boolean; source?: string };
    };
    const m = d.messages ?? {};
    emailLive = Boolean(m.email?.live);
    note(
      `providers: email=${m.email?.provider}/live=${m.email?.live} sms=${m.sms?.provider}/live=${m.sms?.live}`,
    );
    // B9 — the one integration most worth probing from outside was missing here.
    assert(
      'P-PRE-B9',
      !!d.payments && typeof d.payments.provider === 'string',
      '/api/health يكشف حالة مزوّد الدفع',
      d.payments ? `provider=${d.payments.provider} live=${d.payments.live} key=${d.payments.liveKey}` : 'غائب',
    );
  }

  await snapshotAndDisableRules();

  try {
    console.log('\n--- seeding fixtures ---');
    const opCo = await prisma.company.create({
      data: {
        id: `${PREFIX}op-co`,
        name: 'Payverify Operator A',
        type: 'operator',
        status: 'active',
        contactName: 'Payverify Operator A',
        contactEmail: `${PREFIX}op-co@example.com`,
        contactPhone: '0500000031',
      },
    });
    const opCoB = await prisma.company.create({
      data: {
        id: `${PREFIX}op-co-b`,
        name: 'Payverify Operator B',
        type: 'operator',
        status: 'active',
        contactName: 'Payverify Operator B',
        contactEmail: `${PREFIX}op-co-b@example.com`,
        contactPhone: '0500000032',
      },
    });
    const ownerCo = await prisma.company.create({
      data: {
        id: `${PREFIX}owner-co`,
        name: 'Payverify Owner Shell',
        type: 'owner',
        status: 'active',
        contactName: 'Payverify Owner',
        contactEmail: `${PREFIX}owner-co@example.com`,
        contactPhone: '0500000033',
      },
    });
    const opUser = await prisma.user.create({
      data: {
        id: `${PREFIX}op`,
        name: 'Payverify Operator A',
        email: `${PREFIX}op@example.com`,
        phone: '0500000001',
        role: 'operator',
        companyId: opCo.id,
        isActive: true,
      },
    });
    const opUserB = await prisma.user.create({
      data: {
        id: `${PREFIX}op-b`,
        name: 'Payverify Operator B',
        email: `${PREFIX}op-b@example.com`,
        phone: '0500000002',
        role: 'operator',
        companyId: opCoB.id,
        isActive: true,
      },
    });
    const ownerUser = await prisma.user.create({
      data: {
        id: `${PREFIX}owner`,
        name: 'Payverify Owner',
        email: `${PREFIX}owner@example.com`,
        phone: '0500000003',
        role: 'owner',
        companyId: ownerCo.id,
        isActive: true,
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        id: `${PREFIX}owner-b`,
        name: 'Payverify Owner B',
        email: `${PREFIX}owner-b@example.com`,
        phone: '0500000004',
        role: 'owner',
        isActive: true,
      },
    });
    const workerUser = await prisma.user.create({
      data: {
        id: `${PREFIX}worker`,
        name: 'Payverify Worker',
        email: `${PREFIX}worker@example.com`,
        phone: '0500000005',
        role: 'cleaning_worker',
        companyId: opCo.id,
        isActive: true,
      },
    });
    const adminUser = await prisma.user.create({
      data: {
        id: `${PREFIX}admin`,
        name: 'Payverify Admin',
        email: `${PREFIX}admin@example.com`,
        phone: '0500000006',
        role: 'admin',
        isActive: true,
      },
    });
    const propA = await prisma.property.create({
      data: {
        id: PROP_A,
        name: 'Payverify Property A',
        nameAr: 'عقار التحقق للمدفوعات',
        address: 'Test',
        city: 'Riyadh',
        type: 'apartment',
        ownerId: ownerUser.id,
        operatorId: opUser.id,
        companyId: opCo.id,
        totalUnits: 1,
      },
    });
    const propC = await prisma.property.create({
      data: {
        id: PROP_C,
        name: 'Payverify Property C',
        nameAr: 'عقار التحقق ج',
        address: 'Test',
        city: 'Riyadh',
        type: 'apartment',
        ownerId: ownerB.id,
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
        pricePerNight: 10,
      },
    });
    const unitC = await prisma.unit.create({
      data: {
        id: `${PREFIX}unit-c`,
        propertyId: propC.id,
        unitNumber: '903',
        floor: 9,
        bedrooms: 1,
        bathrooms: 1,
        status: 'available',
        pricePerNight: 10,
      },
    });

    const opCookie = await mintCookie(opUser.id);
    const opBCookie = await mintCookie(opUserB.id);
    const ownerCookie = await mintCookie(ownerUser.id);
    const workerCookie = await mintCookie(workerUser.id);
    const adminCookie = await mintCookie(adminUser.id);

    /** Direct-DB booking (fires no automation — used where the trigger is noise). */
    async function mkBooking(
      id: string,
      opts: Partial<{ unitId: string; propertyId: string; ownerId: string; totalAmount: number; offset: number }> = {},
    ) {
      const off = opts.offset ?? 10;
      return prisma.booking.create({
        data: {
          id: `${PREFIX}${id}`,
          unitId: opts.unitId ?? unitA.id,
          propertyId: opts.propertyId ?? propA.id,
          ownerId: opts.ownerId ?? ownerUser.id,
          operatorId: opUser.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          source: 'manual',
          status: 'confirmed',
          checkIn: day(off),
          checkOut: day(off + 2),
          totalAmount: opts.totalAmount ?? BOOKING_TOTAL,
          nightsCount: 2,
        },
      });
    }

    /** Booking created over HTTP (fires booking_created — used by P-AUTO). */
    async function postBooking(id: string, offset: number, cookie: string) {
      return POST(
        '/api/bookings',
        {
          id: `${PREFIX}${id}`,
          unitId: unitA.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(offset)),
          checkOut: iso(day(offset + 2)),
          source: 'manual',
          totalAmount: BOOKING_TOTAL,
        },
        cookie,
      );
    }

    /** A paid payment that did not go through a gateway (fixture, not a test). */
    const seedPaid = (id: string, bookingId: string, amount: number) =>
      prisma.payment.create({
        data: {
          id: `${PREFIX}${id}`,
          amount,
          currency: 'SAR',
          description: 'payverify seeded paid',
          status: 'paid',
          type: 'custom',
          provider: 'manual',
          paidAt: new Date(),
          bookingId,
        },
      });

    /**
     * A synthetic gateway payment: real shape, provider id that Tap never
     * issued. Written straight through Prisma with the historical
     * `type: 'deposit'` ON PURPOSE — links are no longer minted that way, but
     * rows created before the single-payment change still carry it and every
     * consumer (webhook, settlement, list badge) must keep handling them.
     */
    const seedInitiated = (
      id: string,
      bookingId: string | null,
      amount: number,
      extra: { providerId?: string; status?: string; expiresAt?: Date } = {},
    ) =>
      prisma.payment.create({
        data: {
          id: `${PREFIX}${id}`,
          amount,
          currency: 'SAR',
          description: 'payverify synthetic charge',
          status: (extra.status ?? 'initiated') as never,
          type: 'deposit',
          provider: 'tap',
          providerId: extra.providerId ?? `chg_payverify_${randomBytes(6).toString('hex')}`,
          expiresAt: extra.expiresAt ?? null,
          bookingId,
        },
      });

    const bLink = (await mkBooking('b-link', { offset: 10 })).id;
    const bPartial = (await mkBooking('b-partial', { offset: 14 })).id;
    const bHook = (await mkBooking('b-hook', { offset: 18 })).id;
    const bFail = (await mkBooking('b-fail', { offset: 22 })).id;
    const bCxl = (await mkBooking('b-cxl', { offset: 26 })).id;
    const bVoid = (await mkBooking('b-void', { offset: 30 })).id;
    const bCash = (await mkBooking('b-cash', { offset: 34 })).id;
    const bMsg = (await mkBooking('b-msg', { offset: 38 })).id;
    const bZero = (await mkBooking('b-zero', { offset: 42, totalAmount: 0 })).id;
    const bPaid = (await mkBooking('b-paid', { offset: 46 })).id;
    const bBlk = (await mkBooking('b-blk', { offset: 50, unitId: unitC.id, propertyId: propC.id, ownerId: ownerB.id })).id;
    const bB2 = (await mkBooking('b-b2', { offset: 58 })).id;
    // One link per booking (2026-08-21): scenarios that used to mint several
    // links on bLink now each need their own booking.
    const bCoerce = (await mkBooking('b-coerce', { offset: 62 })).id;
    const bCustom = (await mkBooking('b-custom', { offset: 66 })).id;

    const R = {
      paid: (
        await mkRule('r-paid', 'payment_completed', [
          { type: 'create_notification', params: { message: 'تحقق دفع: {{guestName}}' } },
        ])
      ).id,
      // `params.type` is a LEGACY key kept on purpose: rules saved before the
      // single-payment change still carry it, and the action must ignore it
      // instead of failing (see P-AUTO).
      linkAuto: (
        await mkRule('r-linkauto', 'booking_created', [
          { type: 'send_payment_link', params: { type: 'deposit' } },
        ])
      ).id,
    };

    // P-PRE — provider configuration sanity
    console.log('\n--- P-PRE: حالة مزوّد الدفع ---');
    {
      const r = await GET('/api/payments/status', opCookie);
      const d = (r.body?.data ?? {}) as { provider?: string; live?: boolean; liveKey?: boolean; source?: string };
      assert(
        'P-PRE-status',
        r.status === 200 && d.provider === 'tap' && d.live === true,
        'مزوّد الدفع الفعّال هو Tap ومباشر',
        `provider=${d.provider} live=${d.live} liveKey=${d.liveKey} source=${d.source}`,
      );
      if (d.liveKey) note('المفتاح الفعّال sk_live — كل رابط يُنشأ هنا حقيقي (غير مدفوع، ويُلغى في النهاية).');
      const anon = await GET('/api/payments/status');
      assert('P-PRE-anon', anon.status === 401, 'حالة المزوّد محجوبة بلا جلسة (401)', `HTTP ${anon.status}`);
    }

    // P-LINK — real Tap link creation
    console.log('\n--- P-LINK: إنشاء روابط دفع حقيقية عبر Tap ---');
    let fullPaymentId: string | undefined;
    {
      const r = await POST('/api/payments', { bookingId: bLink, send: false }, opCookie);
      fullPaymentId = bodyId(r);
      const row = await paymentById(fullPaymentId);
      assert(
        'P-LINK-full',
        r.status === 201 && row?.amount === TOTAL_MINOR && row?.type === 'full' && row?.status === 'initiated',
        'الرابط الافتراضي يحصّل كامل الرصيد المستحق (2000 هللة) بنوع full وحالة initiated',
        `HTTP ${r.status} amount=${row?.amount} type=${row?.type} status=${row?.status} ${r.body?.error ?? ''}`,
      );
      assert(
        'P-LINK-tap',
        !!row?.providerId?.startsWith('chg_') && !!row?.url?.startsWith('https://') && row?.provider === 'tap',
        'Tap أعاد معرّف شحنة ورابط دفع مستضاف',
        `provider=${row?.provider} providerId=${row?.providerId?.slice(0, 14)}… url=${row?.url ? 'موجود' : 'غائب'}`,
      );
      assert(
        'P-LINK-desc',
        !!row?.description?.includes('دفعة —') &&
          !!row?.description?.includes('عقار التحقق للمدفوعات') &&
          !!row?.description?.includes('901') &&
          !!row?.description?.includes('ضيف التحقق'),
        'الوصف التلقائي يذكر العقار والوحدة والضيف',
        row?.description ?? '-',
      );
      if (row?.url) note(`رابط Tap حقيقي (غير مدفوع): ${row.url}`);
    }
    {
      // ONE link per booking (2026-08-21): while the first link is still
      // payable, a second request must be refused and point at the existing
      // link instead of minting a duplicate the guest could pay twice.
      const r = await POST('/api/payments', { bookingId: bLink, send: false }, opCookie);
      const existing = (r.body as { existingPaymentId?: string } | null)?.existingPaymentId;
      const count = await prisma.payment.count({ where: { bookingId: bLink, status: 'initiated' } });
      assert(
        'P-LINK-dup',
        r.status === 409 && r.body?.error === 'active_link_exists' && existing === fullPaymentId && count === 1,
        'رابط ثانٍ لحجز عليه رابط قابل للدفع مرفوض (409 active_link_exists) ويشير للرابط القائم',
        `HTTP ${r.status} ${r.body?.error} existing=${existing === fullPaymentId ? 'نفس الرابط' : existing} initiated=${count}`,
      );
    }
    {
      // Accept-and-ignore shim: an old mobile build still sends `type`. The
      // link must come out as the whole outstanding balance regardless.
      const r = await POST('/api/payments', { bookingId: bCoerce, type: 'deposit', send: false }, opCookie);
      const row = await paymentById(bodyId(r));
      assert(
        'P-LINK-coerce',
        r.status === 201 && row?.amount === TOTAL_MINOR && row?.type === 'full',
        'نوع قديم (deposit) من عميل متقادم يُقبل ويُتجاهل — الرابط كامل المتبقي (2000 هللة) بنوع full',
        `HTTP ${r.status} amount=${row?.amount} type=${row?.type}`,
      );
    }
    {
      const r = await POST('/api/payments', { bookingId: bCustom, amount: 1000, send: false }, opCookie);
      const row = await paymentById(bodyId(r));
      assert(
        'P-LINK-custom',
        r.status === 201 && row?.amount === 1000 && row?.type === 'custom',
        'مبلغ صريح بلا نوع يصير custom بنفس القيمة',
        `HTTP ${r.status} amount=${row?.amount} type=${row?.type}`,
      );
      // Once the live link dies (cancelled here straight in the DB — the same
      // state a booking cancellation / expiry leaves behind), a NEW link is
      // allowed again: that is the "أُلغي الرابط السابق — أنشئ رابطاً جديداً"
      // path the booking card offers.
      if (row) await prisma.payment.update({ where: { id: row.id }, data: { status: 'canceled' } });
      const again = await POST('/api/payments', { bookingId: bCustom, send: false }, opCookie);
      const row2 = await paymentById(bodyId(again));
      assert(
        'P-LINK-revive',
        again.status === 201 && row2?.status === 'initiated' && row2?.id !== row?.id,
        'بعد إلغاء الرابط القائم يُسمح بإنشاء رابط جديد للحجز نفسه',
        `HTTP ${again.status} ${again.body?.error ?? ''} status=${row2?.status}`,
      );
    }
    {
      await seedPaid('pay-part', bPartial, PARTIAL_MINOR); // 5 SAR already paid of 20
      const r = await POST('/api/payments', { bookingId: bPartial, type: 'remaining', send: false }, opCookie);
      const row = await paymentById(bodyId(r));
      assert(
        'P-LINK-rem',
        r.status === 201 && row?.amount === TOTAL_MINOR - PARTIAL_MINOR && row?.type === 'remaining',
        // 'full' would badge this "كامل" next to an amount that is not the
        // whole booking — something has already been paid, so the list must
        // say "متبقٍ" instead.
        'الرابط يخصم المدفوع مسبقاً (1500 هللة) ويُسجَّل remaining (وليس full — شيء دُفع مسبقاً)',
        `HTTP ${r.status} amount=${row?.amount} type=${row?.type}`,
      );
    }

    // P-ERR — refusal paths
    console.log('\n--- P-ERR: مسارات الرفض ---');
    {
      const r = await POST('/api/payments', {}, opCookie);
      assert('P-ERR-nobody', r.status === 400 && r.body?.error === 'missing_bookingId', 'طلب بلا bookingId مرفوض', `HTTP ${r.status} ${r.body?.error}`);
    }
    {
      const r = await POST('/api/payments', { bookingId: `${PREFIX}ghost`, send: false }, opCookie);
      assert('P-ERR-missing', r.status === 404 && r.body?.error === 'booking_not_found', 'حجز غير موجود → 404', `HTTP ${r.status} ${r.body?.error}`);
    }
    {
      const r = await POST('/api/payments', { bookingId: bZero, send: false }, opCookie);
      assert('P-ERR-zero', r.status === 400 && r.body?.error === 'nothing_to_charge', 'حجز بإجمالي 0 → nothing_to_charge', `HTTP ${r.status} ${r.body?.error}`);
    }
    {
      const r = await POST('/api/payments', { bookingId: bZero, amount: 50, send: false }, opCookie);
      assert('P-ERR-small', r.status === 400 && r.body?.error === 'amount_too_small', 'أقل من الحد الأدنى (100 هللة) مرفوض', `HTTP ${r.status} ${r.body?.error}`);
    }
    {
      await seedPaid('pay-full', bPaid, TOTAL_MINOR);
      const r = await POST('/api/payments', { bookingId: bPaid, type: 'remaining', send: false }, opCookie);
      assert('P-ERR-paidout', r.status === 400 && r.body?.error === 'nothing_to_charge', 'حجز مدفوع بالكامل → لا متبقٍ للتحصيل', `HTTP ${r.status} ${r.body?.error}`);
    }
    {
      await prisma.blockedPartner.create({
        data: { id: `${PREFIX}block-1`, blockerCompanyId: opCo.id, blockedUserId: ownerB.id },
      });
      const r = await POST('/api/payments', { bookingId: bBlk, type: 'deposit', send: false }, opCookie);
      assert('P-ERR-blocked', r.status === 403 && r.body?.error === 'blocked_partner', 'رابط دفع لشريك محظور مرفوض (403)', `HTTP ${r.status} ${r.body?.error}`);
      await prisma.blockedPartner.deleteMany({ where: { id: `${PREFIX}block-1` } });
    }

    // P-MSG — the link actually reaches the guest (live email; email is the
    // ONLY channel for payment links since 2026-08-21 — no SMS/WhatsApp copy)
    console.log('\n--- P-MSG: إرسال الرابط فعلياً للضيف (بريد فقط) ---');
    {
      const r = await POST('/api/payments', { bookingId: bMsg, type: 'deposit' }, opCookie);
      const sent = ((r.body?.data ?? {}) as { sentChannels?: string[] }).sentChannels ?? [];
      assert('P-MSG-post', r.status === 201, 'إنشاء رابط مع الإرسال', `HTTP ${r.status} channels=${sent.join('+') || 'لا شيء'}`);
      const msg = await messageByBody(bMsg, 'مبلغ مستحق للحجز في');
      const all = await prisma.message.findMany({ where: { bookingId: bMsg } });
      const nonEmail = all.filter((m) => m.channel !== 'email');
      const email = all.find((m) => m.channel === 'email');
      assert(
        'P-MSG-email-only',
        nonEmail.length === 0 && sent.every((c) => c === 'بريد'),
        'لا تُرسل أي نسخة عبر SMS/واتساب — البريد هو القناة الوحيدة لروابط الدفع',
        `channels=${sent.join('+') || 'لا شيء'} non-email rows=${nonEmail.map((m) => m.channel).join(',') || 'لا شيء'}`,
      );
      assert(
        'P-MSG-email',
        !!email && (!emailLive || email.status === 'sent'),
        emailLive ? 'بريد بالرابط أُرسل فعلاً' : 'صف بريد أُنشئ (مزوّد البريد غير مفعّل)',
        `status=${email?.status} provider=${email?.provider} err=${email?.error ?? '-'}`,
      );
      assert(
        'P-MSG-url',
        !!msg?.body?.includes('https://'),
        'نص الرسالة يحمل رابط الدفع نفسه',
        (msg?.body ?? '').slice(0, 60).replace(/\n/g, ' '),
      );
      const notif = await prisma.notification.findFirst({
        where: { propertyId: propA.id, messageAr: { contains: 'تم إرسال رابط دفع' } },
      });
      assert(
        'P-MSG-notif',
        !!notif && notif.audience === 'company' && notif.companyId === opCo.id,
        'إشعار داخلي «تم إرسال رابط دفع» بنطاق الشركة',
        `audience=${notif?.audience} company=${notif?.companyId ?? 'null'}`,
      );
    }

    // P-REFRESH — reading a live charge back from Tap
    console.log('\n--- P-REFRESH: تحديث الحالة من Tap + الحالة العامة للضيف ---');
    {
      const r = await GET(`/api/payments/${fullPaymentId}`, opCookie);
      const d = (r.body?.data ?? {}) as { status?: string };
      assert(
        'P-REFRESH-get',
        r.status === 200 && d.status === 'initiated',
        'قراءة الشحنة الحية من Tap تُبقيها بانتظار الدفع',
        `HTTP ${r.status} status=${d.status}`,
      );
      const pub = await GET(`/api/payments/${fullPaymentId}/public-status`);
      const keys = Object.keys((pub.body?.data ?? {}) as object);
      assert(
        'P-REFRESH-pub',
        pub.status === 200 && keys.length === 1 && keys[0] === 'status',
        'الحالة العامة (بلا جلسة) تعيد الحالة فقط ولا تسرّب أي تفاصيل',
        `HTTP ${pub.status} keys=${keys.join(',')}`,
      );
      const missing = await GET(`/api/payments/${PREFIX}ghost/public-status`);
      assert('P-REFRESH-404', missing.status === 404, 'معرّف مجهول → 404', `HTTP ${missing.status}`);
    }

    // P-HOOK — the signed webhook lifecycle (no money moves)
    console.log('\n--- P-HOOK: دورة حياة webhook موقّع من Tap ---');
    await enable([R.paid]);
    {
      const hookPay = await seedInitiated('pay-hook', bHook, PARTIAL_MINOR);
      const r = await postSignedWebhook(hookPay.providerId!, 'CAPTURED', PARTIAL_MINOR / 100);
      assert('P-HOOK-ok', r.status === 200, 'webhook موقّع قُبل', `HTTP ${r.status} ${r.body?.error ?? ''}`);

      const row = await prisma.payment.findUnique({ where: { id: hookPay.id } });
      assert('P-HOOK-paid', row?.status === 'paid' && !!row?.paidAt, 'الدفعة صارت paid بوقت دفع', `status=${row?.status} paidAt=${row?.paidAt ? 'مضبوط' : 'غائب'}`);

      const tx = await prisma.transaction.findFirst({ where: { sourcePaymentId: hookPay.id } });
      assert(
        'P-HOOK-tx',
        !!tx && tx.amount === PARTIAL_MINOR / 100 && tx.companyId === opCo.id,
        'صف إيراد أُنشئ ومربوط بالدفعة وبالشركة',
        tx ? `amount=${tx.amount} company=${tx.companyId} direction=${tx.direction}` : 'غائب',
      );
      const notif = await prisma.notification.findFirst({
        where: { propertyId: propA.id, messageAr: { contains: 'تم استلام دفعة من' } },
      });
      assert('P-HOOK-notif', !!notif, 'إشعار «تم استلام دفعة» أُنشئ', notif ? `company=${notif.companyId}` : 'غائب');
      const l = await logsFor(R.paid, bHook);
      assert('P-HOOK-auto', l.length === 1 && l[0].success, 'أتمتة payment_completed عملت مرة واحدة', l[0]?.summary ?? 'لا سجل');

      // Replay: the same status again must change nothing.
      await postSignedWebhook(hookPay.providerId!, 'CAPTURED', PARTIAL_MINOR / 100);
      const txCount = await prisma.transaction.count({ where: { sourcePaymentId: hookPay.id } });
      const notifCount = await prisma.notification.count({
        where: { propertyId: propA.id, messageAr: { contains: 'تم استلام دفعة من' } },
      });
      const l2 = await logsFor(R.paid, bHook);
      assert(
        'P-HOOK-idem',
        txCount === 1 && notifCount === 1 && l2.length === 1,
        'إعادة إرسال نفس الـ webhook لا تكرّر الإيراد ولا الإشعار ولا الأتمتة',
        `tx=${txCount} notif=${notifCount} logs=${l2.length}`,
      );

      const bad = await postSignedWebhook(hookPay.providerId!, 'CAPTURED', PARTIAL_MINOR / 100, { badSignature: true });
      assert('P-HOOK-badsig', bad.status === 401, 'توقيع خاطئ مرفوض (401)', `HTTP ${bad.status}`);

      const ghost = await postSignedWebhook(`chg_payverify_ghost${randomBytes(3).toString('hex')}`, 'CAPTURED', 5);
      const ghostBody = (ghost.body?.data ?? {}) as { ignored?: boolean };
      assert('P-HOOK-unknown', ghost.status === 200 && ghostBody.ignored === true, 'معرّف شحنة مجهول يُتجاهل بأمان', `HTTP ${ghost.status} ignored=${ghostBody.ignored}`);
    }
    {
      const failPay = await seedInitiated('pay-fail', bFail, PARTIAL_MINOR);
      const r = await postSignedWebhook(failPay.providerId!, 'FAILED', PARTIAL_MINOR / 100);
      const row = await prisma.payment.findUnique({ where: { id: failPay.id } });
      assert('P-HOOK-fail', r.status === 200 && row?.status === 'failed', 'دفعة فاشلة تُسجَّل failed', `HTTP ${r.status} status=${row?.status}`);
      const notif = await prisma.notification.findFirst({
        where: { propertyId: propA.id, type: 'payment_failed' },
      });
      assert(
        'P-HOOK-failnotif',
        !!notif,
        'إشعار يخبر الشركة بفشل الدفع (كان الفشل يمر بصمت)',
        notif ? `type=${notif.type}` : 'لا إشعار فشل',
      );
    }
    {
      // A guest paying a link we already cancelled locally. Tap cannot cancel a
      // hosted `chg_` link, so this is reachable in production.
      const cxlPay = await seedInitiated('pay-cxl', bCxl, PARTIAL_MINOR, { status: 'canceled' });
      const r = await postSignedWebhook(cxlPay.providerId!, 'CAPTURED', PARTIAL_MINOR / 100);
      const row = await prisma.payment.findUnique({ where: { id: cxlPay.id } });
      const tx = await prisma.transaction.findFirst({ where: { sourcePaymentId: cxlPay.id } });
      assert(
        'P-HOOK-cxl',
        r.status === 200 && row?.status === 'paid' && !!tx,
        'الدفع على رابط ملغي يُسجَّل فعلاً (المال تحرّك)',
        `HTTP ${r.status} status=${row?.status} tx=${tx ? 'موجود' : 'غائب'}`,
      );
      const warn = await prisma.notification.findFirst({
        where: { propertyId: propA.id, type: 'payment_after_cancel' },
      });
      assert(
        'P-HOOK-cxl-warn',
        !!warn,
        'إنذار واضح بدل التسوية الصامتة على حجز ملغي',
        warn ? `type=${warn.type} — «${warn.titleAr}»` : 'لا إنذار — تمت التسوية بصمت',
      );
    }
    await disable([R.paid]);

    // P-VOID — cancelling the booking kills the unpaid link
    console.log('\n--- P-VOID: إلغاء الحجز يُبطل الرابط غير المدفوع ---');
    {
      const r = await POST('/api/payments', { bookingId: bVoid, amount: 1000, send: false }, opCookie);
      const created = await paymentById(bodyId(r));
      assert('P-VOID-link', r.status === 201 && created?.status === 'initiated', 'رابط حقيقي بانتظار الدفع', `HTTP ${r.status} status=${created?.status}`);
      const patch = await PATCH(`/api/bookings/${bVoid}`, { status: 'cancelled' }, opCookie);
      assert('P-VOID-patch', patch.status === 200, 'إلغاء الحجز عبر API', `HTTP ${patch.status} ${patch.body?.error ?? ''}`);
      const after = await paymentById(created?.id);
      assert('P-VOID-db', after?.status === 'canceled', 'الرابط صار ملغى في VIORA', `status=${after?.status}`);
      gap(
        'P-VOID-provider',
        (after?.providerId ?? '').startsWith('chg_'),
        'روابط charge تبقى قابلة للدفع لدى Tap بعد الإلغاء (Tap لا يدعم إلغاء الشحنة — يحتاج وضع invoice أو استرداد)',
        `providerId=${after?.providerId?.slice(0, 12)}…`,
      );
    }

    // P-DEL — a booking with money on it can't just vanish
    console.log('\n--- P-DEL: حارس حذف الحجوزات ذات السجلات المالية ---');
    {
      const r = await DEL(`/api/bookings/${bHook}`, opCookie);
      // `fail()` spreads its details onto the body itself, not under `details`.
      const details = (r.body ?? {}) as { paidPayments?: number; transactions?: number };
      assert(
        'P-DEL-409',
        r.status === 409 &&
          r.body?.error === 'booking_has_financial_records' &&
          details.paidPayments === 1 &&
          (details.transactions ?? 0) >= 1,
        'حذف حجز بدفعة مدفوعة مرفوض (409) مع تفاصيل السجلات المالية',
        `HTTP ${r.status} paid=${details.paidPayments} tx=${details.transactions}`,
      );
      const forced = await DEL(`/api/bookings/${bHook}?force=true`, opCookie);
      const orphan = await prisma.payment.findUnique({ where: { id: `${PREFIX}pay-hook` } });
      assert(
        'P-DEL-force',
        forced.status === 200 && !!orphan && orphan.bookingId === null,
        'الحذف القسري ينجح والدفعة تبقى للسجل المالي بلا حجز',
        `HTTP ${forced.status} payment=${orphan ? 'باقية' : 'ضاعت'} bookingId=${orphan?.bookingId ?? 'null'}`,
      );
    }

    // P-CASH — cash collected in person
    console.log('\n--- P-CASH: تسجيل دفعة نقدية يدوية ---');
    await enable([R.paid]);
    {
      // Count first: an earlier scenario already produced one of these, so only
      // a DELTA proves the cash path raised its own.
      const notifWhere = { propertyId: propA.id, messageAr: { contains: 'تم استلام دفعة من' } };
      const notifBefore = await prisma.notification.count({ where: notifWhere });
      const r = await POST(
        '/api/transactions',
        {
          type: 'revenue',
          amount: 15,
          bookingId: bCash,
          propertyId: propA.id,
          ownerId: ownerUser.id,
          description: 'payverify نقدي',
          category: 'payment',
        },
        opCookie,
      );
      assert('P-CASH-post', r.status === 201, 'تسجيل إيراد نقدي لحجز', `HTTP ${r.status} ${r.body?.error ?? ''}`);
      const pay = (await payments(bCash))[0];
      assert(
        'P-CASH-pay',
        pay?.status === 'paid' && pay?.provider === 'manual' && pay?.amount === 1500,
        'صف دفع مدفوع يدوياً (1500 هللة) أُنشئ',
        `status=${pay?.status} provider=${pay?.provider} amount=${pay?.amount}`,
      );
      assert('P-CASH-method', pay?.method === 'cash', 'وسيلة الدفع مسجَّلة «cash»', `method=${pay?.method ?? 'null'}`);
      const notifAfter = await prisma.notification.count({ where: notifWhere });
      assert(
        'P-CASH-notif',
        notifAfter === notifBefore + 1,
        'إشعار استلام دفعة يعمل للكاش أيضاً',
        `قبل=${notifBefore} بعد=${notifAfter}`,
      );
      const l = await logsFor(R.paid, bCash);
      assert(
        'P-CASH-auto',
        l.length === 1 && l[0].success,
        'أتمتة payment_completed تعمل للكاش (قالب واتساب الشكر)',
        l[0]?.summary ?? 'لا سجل — الكاش لا يشغّل الأتمتة',
      );
    }
    await disable([R.paid]);

    // P-OVER — lowering a total below what was already paid
    console.log('\n--- P-OVER: تنبيه الدفع الزائد ---');
    {
      const r = await PATCH(`/api/bookings/${bCash}`, { totalAmount: 10 }, opCookie);
      const w = ((r.body?.data ?? {}) as { paymentWarning?: { overpaidMinor?: number; paidMinor?: number } }).paymentWarning;
      assert(
        'P-OVER-warn',
        r.status === 200 && w?.overpaidMinor === 500,
        'خفض الإجمالي تحت المدفوع يرفع تنبيه دفع زائد',
        `HTTP ${r.status} overpaid=${w?.overpaidMinor} paid=${w?.paidMinor}`,
      );
    }

    {
      // Editing the total under a live link (bLink still carries its 2000
      // link from P-LINK) must void it the same way — the link now collects
      // the wrong amount.
      const r = await PATCH(`/api/bookings/${bLink}`, { totalAmount: BOOKING_TOTAL + 5 }, opCookie);
      const row = await paymentById(fullPaymentId);
      assert(
        'P-OVER-stale-link',
        r.status === 200 && row?.status === 'canceled',
        'تعديل إجمالي الحجز يُلغي رابط الدفع القائم الذي صار مبلغه قديماً',
        `HTTP ${r.status} link=${row?.status}`,
      );
    }

    // P-B2 — a second link after a partial payment must never re-charge the
    // total (the historical overcharge bug: the guest paid part of the stay,
    // then got a link for the whole thing again).
    console.log('\n--- P-B2: رابط جديد بعد دفعة جزئية يُحصّل المتبقي فقط ---');
    {
      const first = await POST('/api/payments', { bookingId: bB2, send: false }, opCookie);
      const firstRow = await paymentById(bodyId(first));
      assert(
        'P-B2-first',
        first.status === 201 && firstRow?.amount === TOTAL_MINOR && firstRow?.type === 'full',
        'على حجز لم يُدفع منه شيء: الرابط الأول = الإجمالي (2000 هللة) بنوع full',
        `HTTP ${first.status} amount=${firstRow?.amount} type=${firstRow?.type} ${first.body?.error ?? ''}`,
      );

      // Part of the stay gets settled (5 من 20 ر.س) — recorded through the
      // real cash route, which (one link per booking, 2026-08-21) must void
      // the now-stale 2000-halala link: it would overcharge AND block a
      // correct one.
      const cash = await POST(
        '/api/transactions',
        {
          type: 'revenue',
          amount: PARTIAL_MINOR / 100,
          bookingId: bB2,
          propertyId: propA.id,
          ownerId: ownerUser.id,
          description: 'payverify نقدي جزئي',
          category: 'payment',
        },
        opCookie,
      );
      const firstAfter = await paymentById(firstRow?.id);
      assert(
        'P-B2-stale-voided',
        cash.status === 201 && firstAfter?.status === 'canceled',
        'تسجيل دفعة نقدية يُلغي الرابط القائم الذي صار مبلغه خاطئاً (حتى لا يحصّل زيادة ولا يمنع رابطاً صحيحاً)',
        `HTTP ${cash.status} ${cash.body?.error ?? ''} first=${firstAfter?.status}`,
      );

      // `type: 'full'` here is a stale client asking for "كامل المبلغ" — it is
      // accepted and ignored, and must NOT resurrect the overcharge.
      const second = await POST('/api/payments', { bookingId: bB2, type: 'full', send: false }, opCookie);
      const secondRow = await paymentById(bodyId(second));
      assert(
        'P-B2-remaining',
        second.status === 201 &&
          secondRow?.amount === TOTAL_MINOR - PARTIAL_MINOR &&
          secondRow?.amount !== TOTAL_MINOR,
        'الرابط الثاني يحصّل المتبقي (1500 هللة) فقط، ولا يعيد تحصيل الإجمالي كاملاً — وإلا فدفع زائد مضمون',
        `HTTP ${second.status} amount=${secondRow?.amount} (الإجمالي=${TOTAL_MINOR}، المدفوع=${PARTIAL_MINOR})`,
      );
      assert(
        'P-B2-not-badged-full',
        secondRow?.type === 'remaining',
        // Same amount, different badge: once something is already paid, the
        // list must say "متبقٍ" — badging this "كامل" next to 1500 هللة next
        // to a 2000 هللة booking claims the guest paid the whole stay.
        'ويُسجَّل remaining، لا full — القائمة يجب ألا تصف رابطاً جزئياً بأنه "كامل"',
        `type=${secondRow?.type}`,
      );
    }

    // P-EXP — an expired link must stop being payable
    console.log('\n--- P-EXP: تفعيل انتهاء صلاحية الرابط ---');
    {
      const exp = await seedInitiated('pay-exp', bLink, PARTIAL_MINOR, {
        providerId: `chg_payverify_exp${randomBytes(3).toString('hex')}`,
        expiresAt: new Date(Date.now() - 3_600_000),
      });
      const pub = await GET(`/api/payments/${exp.id}/public-status`);
      const d = (pub.body?.data ?? {}) as { status?: string };
      const row = await prisma.payment.findUnique({ where: { id: exp.id } });
      assert('P-EXP-pub', d.status === 'expired', 'رابط منتهي الصلاحية يُعلن منتهياً', `status=${d.status}`);
      assert('P-EXP-db', row?.status === 'expired', 'وحالته تُحدَّث في قاعدة البيانات', `status=${row?.status}`);
    }

    // P-ISO — tenant isolation across every payment surface
    console.log('\n--- P-ISO: العزل بين المستأجرين ---');
    {
      const r = await GET('/api/payments', opBCookie);
      const list = ((r.body?.data ?? []) as { id: string; bookingId?: string | null }[]) ?? [];
      const leaked = list.filter((x) => x.id.startsWith(PREFIX) || (x.bookingId ?? '').startsWith(PREFIX));
      assert('P-ISO-listB', r.status === 200 && leaked.length === 0, 'مشغّل آخر لا يرى أي دفعة من مستأجرنا', `HTTP ${r.status} تسريب=${leaked.length}`);
    }
    {
      const r = await GET('/api/payments', ownerCookie);
      const list = ((r.body?.data ?? []) as { bookingId?: string | null }[]) ?? [];
      const mine = list.filter((x) => (x.bookingId ?? '').startsWith(PREFIX)).length;
      // Owners were dropped from the payments list on 2026-08-20 (guest
      // payment links are the operating company's collection workflow; owners
      // get settled money via /financial + /party-accounts) — the registry
      // must keep refusing them.
      assert('P-ISO-owner-list', r.status === 403 && mine === 0, 'المالك لا يستعرض روابط الدفع (403 — أُسقط 2026-08-20)', `HTTP ${r.status} rows=${mine}`);
    }
    {
      const w = await GET('/api/payments', workerCookie);
      assert('P-ISO-worker', w.status === 403, 'العامل ممنوع من المدفوعات (403)', `HTTP ${w.status}`);
      const anon = await GET('/api/payments');
      assert('P-ISO-anon', anon.status === 401, 'بلا جلسة → 401', `HTTP ${anon.status}`);
    }
    {
      const r = await GET(`/api/payments/${fullPaymentId}`, opBCookie);
      assert('P-ISO-getB', r.status === 403 || r.status === 404, 'مشغّل آخر لا يقرأ دفعة ليست له', `HTTP ${r.status}`);
    }
    {
      const r = await GET(`/api/payments/${fullPaymentId}`, ownerCookie);
      assert(
        'P-ISO-owner-get',
        r.status === 200,
        'المالك يقرأ دفعة عقاره (كان محجوباً دائماً)',
        `HTTP ${r.status} ${r.body?.error ?? ''}`,
      );
    }
    {
      const r = await POST('/api/payments', { bookingId: bLink, type: 'deposit', send: false }, opBCookie);
      const leakedId = bodyId(r);
      if (leakedId) await prisma.payment.delete({ where: { id: leakedId } }).catch(() => null);
      assert(
        'P-ISO-postB',
        r.status === 403,
        'مشغّل آخر لا يستطيع سكّ رابط دفع على حجز ليس له',
        `HTTP ${r.status} ${leakedId ? '— أُنشئ رابط عابر للمستأجرين وحُذف' : ''}`,
      );
    }
    {
      const r = await POST('/api/payments', { bookingId: bLink, type: 'deposit', send: false }, ownerCookie);
      assert('P-ISO-owner-post', r.status === 403, 'المالك لا ينشئ روابط دفع (403)', `HTTP ${r.status}`);
    }
    {
      const r = await POST(`/api/payments/${fullPaymentId}/simulate`, {}, opCookie);
      assert(
        'P-ISO-sim',
        r.status === 403 && r.body?.error === 'simulate_disabled_for_live_provider',
        'محاكاة الدفع محجوبة بحارس المزوّد الحي (لا بحجب صامت للصلاحية)',
        `HTTP ${r.status} ${r.body?.error}`,
      );
      const a = await POST(`/api/payments/${fullPaymentId}/simulate`, {}, adminCookie);
      assert(
        'P-ISO-sim-admin',
        a.status === 403 && a.body?.error === 'simulate_disabled_for_live_provider',
        'حتى الأدمن لا يستطيع تزييف دفعة على مزوّد حي',
        `HTTP ${a.status} ${a.body?.error}`,
      );
    }
    {
      await prisma.transfer.create({
        data: {
          id: `${PREFIX}tr-1`,
          type: 'internal',
          status: 'pending',
          amount: 10,
          fromAccount: 'payverify-A',
          toAccount: 'payverify-B',
          description: 'payverify transfer',
          companyId: opCo.id,
        },
      });
      const r = await PATCH('/api/transfers', { id: `${PREFIX}tr-1` }, opBCookie);
      assert(
        'P-ISO-transfer',
        r.status === 403 || r.status === 404,
        'مشغّل آخر لا يستطيع إكمال حوالة ليست له',
        `HTTP ${r.status} ${r.body?.error ?? ''}`,
      );
      await prisma.transfer.update({ where: { id: `${PREFIX}tr-1` }, data: { status: 'pending', executedAt: null } });
      const own = await PATCH('/api/transfers', { id: `${PREFIX}tr-1` }, opCookie);
      const row = await prisma.transfer.findUnique({ where: { id: `${PREFIX}tr-1` } });
      assert(
        'P-ISO-transfer-own',
        own.status === 200 && row?.status === 'completed',
        'صاحب الحوالة يكملها بشكل طبيعي',
        `HTTP ${own.status} status=${row?.status}`,
      );
    }

    // P-AUTO — the send_payment_link automation, end to end
    console.log('\n--- P-AUTO: أتمتة إرسال رابط الدفع عند إنشاء الحجز ---');
    await enable([R.linkAuto]);
    {
      const r = await postBooking('b-auto', 54, opCookie);
      assert('P-AUTO-post', r.status === 201, 'إنشاء حجز يشغّل القاعدة', `HTTP ${r.status} ${r.body?.error ?? ''}`);
      const l = await logsFor(R.linkAuto, `${PREFIX}b-auto`);
      // Since 2026-08-21 POST /api/bookings mints the direct booking's link
      // itself, so the legacy rule finds it already there: it must log a
      // graceful success ("already exists"), not a failure.
      assert('P-AUTO-log', l.length === 1 && l[0].success, 'الأتمتة سُجّلت ناجحة (الرابط موجود مسبقاً — لا تكرار)', l[0]?.summary ?? 'لا سجل');
      const rows = await payments(`${PREFIX}b-auto`);
      const pay = rows[0];
      assert(
        'P-AUTO-row',
        pay?.amount === TOTAL_MINOR && pay?.type === 'full' && !!pay?.url,
        'رابط حقيقي بكامل المتبقي أُنشئ تلقائياً (params.type القديم في القاعدة مُتجاهَل)',
        `amount=${pay?.amount} type=${pay?.type} url=${pay?.url ? 'موجود' : 'غائب'}`,
      );
      assert(
        'P-AUTO-native',
        rows.length === 1 && pay?.createdName === 'تلقائي عند إنشاء الحجز',
        'الحجز المباشر يحصل على رابط واحد فقط، ممهور «تلقائي عند إنشاء الحجز» (لا رابط ثانٍ من القاعدة)',
        `rows=${rows.length} createdName=${pay?.createdName ?? 'null'}`,
      );
      const autoEmail = await prisma.message.findFirst({
        where: { bookingId: `${PREFIX}b-auto`, channel: 'email', body: { contains: 'مبلغ مستحق' } },
      });
      assert(
        'P-AUTO-email',
        !!autoEmail && (!emailLive || autoEmail.status === 'sent'),
        emailLive ? 'رابط الدفع التلقائي أُرسل للضيف بالبريد فعلاً' : 'صف بريد رابط الدفع التلقائي أُنشئ (مزوّد البريد غير مفعّل)',
        `status=${autoEmail?.status ?? 'غائب'} err=${autoEmail?.error ?? '-'}`,
      );
    }
    await disable([R.linkAuto]);
    {
      // A channel booking (Airbnb etc.) is prepaid through the platform — no
      // auto link may be minted for it.
      const r = await POST(
        '/api/bookings',
        {
          id: `${PREFIX}b-ota`,
          unitId: unitA.id,
          guestName: 'ضيف التحقق',
          guestPhone: GUEST_PHONE,
          guestEmail: GUEST_EMAIL,
          checkIn: iso(day(70)),
          checkOut: iso(day(72)),
          source: 'airbnb',
          totalAmount: BOOKING_TOTAL,
        },
        opCookie,
      );
      const rows = await payments(`${PREFIX}b-ota`);
      assert(
        'P-AUTO-ota',
        r.status === 201 && rows.length === 0,
        'حجز من قناة (Airbnb) لا يحصل على رابط دفع تلقائي — مدفوع عبر المنصة',
        `HTTP ${r.status} rows=${rows.length}`,
      );
    }

    // P-SUB — the public subscription charge
    console.log('\n--- P-SUB: مسار دفع الاشتراك (عام) ---');
    {
      await prisma.plan.create({
        data: {
          id: `${PREFIX}plan`,
          name: 'باقة التحقق',
          slug: `${PREFIX}plan`,
          priceMinor: 1500,
          currency: 'SAR',
          audience: 'all',
          visible: true,
        },
      });
      const subCo = await prisma.company.create({
        data: {
          id: `${PREFIX}sub-co`,
          name: 'Payverify Subscriber',
          type: 'operator',
          status: 'pending',
          contactName: 'Payverify Subscriber',
          contactEmail: `${PREFIX}sub@example.com`,
          contactPhone: '0500000041',
        },
      });
      await prisma.user.create({
        data: {
          id: `${PREFIX}sub-mgr`,
          name: 'Payverify Subscriber',
          email: `${PREFIX}sub@example.com`,
          phone: '0500000041',
          role: 'operator',
          companyId: subCo.id,
          isActive: true,
        },
      });

      const r = await POST(`/api/companies/${subCo.id}/subscribe`, { planId: `${PREFIX}plan` });
      const d = (r.body?.data ?? {}) as { trial?: boolean; paymentId?: string; url?: string };
      assert('P-SUB-post', r.status === 201 && !!d.paymentId && !!d.url, 'طلب اشتراك (بلا جلسة) أنشأ شحنة Tap', `HTTP ${r.status} ${r.body?.error ?? ''}`);
      note('POST /api/companies/[id]/subscribe عام بلا جلسة ولا حد معدّل — مقصود لمسار التسجيل، يُوصى بإضافة rate-limit.');

      const pay = await paymentById(d.paymentId);
      const co = await prisma.company.findUnique({ where: { id: subCo.id } });
      const sub = await prisma.subscription.findFirst({ where: { companyId: subCo.id } });
      assert(
        'P-SUB-row',
        pay?.type === 'subscription' && pay?.companyId === subCo.id && !!pay?.subscriptionId && !!pay?.providerId?.startsWith('chg_'),
        'صف دفع اشتراك مربوط بالشركة والاشتراك وبشحنة Tap',
        `type=${pay?.type} company=${pay?.companyId} sub=${pay?.subscriptionId ? 'مربوط' : 'غائب'}`,
      );
      assert('P-SUB-await', co?.status === 'awaiting_payment' && sub?.status === 'trialing', 'الشركة بانتظار الدفع والاشتراك تجريبي', `company=${co?.status} sub=${sub?.status}`);

      const hook = await postSignedWebhook(pay!.providerId!, 'CAPTURED', 15);
      assert('P-SUB-hook', hook.status === 200, 'webhook اشتراك موقّع قُبل', `HTTP ${hook.status}`);
      const paidRow = await paymentById(d.paymentId);
      const co2 = await prisma.company.findUnique({ where: { id: subCo.id } });
      const sub2 = await prisma.subscription.findFirst({ where: { companyId: subCo.id } });
      const managers = await prisma.user.findMany({ where: { companyId: subCo.id } });
      assert('P-SUB-paid', paidRow?.status === 'paid', 'دفعة الاشتراك صارت paid', `status=${paidRow?.status}`);
      assert('P-SUB-active', sub2?.status === 'active' && !!sub2?.currentPeriodEnd, 'الاشتراك صار فعّالاً لشهر', `status=${sub2?.status} until=${sub2?.currentPeriodEnd?.toISOString().slice(0, 10)}`);
      assert('P-SUB-company', co2?.status === 'active' && co2?.suspensionReason === null, 'الشركة فُتحت فوراً', `status=${co2?.status}`);
      assert('P-SUB-mgr', managers.length === 1 && managers[0].id === `${PREFIX}sub-mgr`, 'التفعيل أعاد ربط المدير الموجود بدل إنشاء حساب جديد', `managers=${managers.map((m) => m.id).join(',')}`);
      const notif = await prisma.notification.findFirst({
        where: { userId: `${PREFIX}sub-mgr`, type: 'company_paid' },
      });
      assert('P-SUB-notif', !!notif, 'إشعار شخصي للمدير بتفعيل الاشتراك', notif ? `audience=${notif.audience}` : 'غائب');
    }

    // P-CRON — money-touching cron endpoints refuse strangers
    console.log('\n--- P-CRON: حماية نقاط الكرون ---');
    {
      const a = await GET('/api/automations/cron');
      assert('P-CRON-auto', a.status === 401, 'كرون الأتمتة بلا secret مرفوض (401)', `HTTP ${a.status}`);
      const s = await GET('/api/subscriptions/cron/charge?secret=payverify-wrong');
      assert('P-CRON-sub', s.status === 401, 'كرون الاشتراكات بـ secret خاطئ مرفوض (401)', `HTTP ${s.status}`);
    }

    for (const r of rows) {
      console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.id.padEnd(20)} | ${r.label}${r.actual ? ` — ${r.actual}` : ''}`);
    }
    console.log(`\n✅ ${pass} نجح   ❌ ${fail} فشل`);
    if (gaps.length) {
      console.log('\nفجوات موثّقة (قيود منصة/قرارات منتج، ليست فشل اختبار):');
      for (const g of gaps) console.log(`  ⚠️  ${g}`);
    }
    if (notes.length) {
      console.log('\nملاحظات:');
      for (const n of notes) console.log(`  · ${n}`);
    }
    if (MODE_KEEP) {
      console.log('\n--keep: البيانات باقية لجولة الواجهة. للتنظيف لاحقاً:');
      console.log('  npx tsx --env-file=.env scripts/verify-payments.ts --cleanup');
      console.log(`\nكوكي المشغّل: ${opCookie}`);
      console.log(`كوكي المالك:  ${ownerCookie}`);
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
