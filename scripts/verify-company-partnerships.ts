// VIORA — live end-to-end verification of the operator<->executor-company
// "partnership" gate (CompanyPartnership, the 2-per-type cap, the full-block
// on task creation, auto-assign when there's a sole partner, and the
// /api/company-partnerships request/approve/reject/withdraw/end lifecycle).
// Self-contained and self-cleaning: creates isolated test data (all ids
// prefixed `cpverify-`) and sessions against a RUNNING dev server, asserts,
// then deletes everything it created in a `finally` block — safe to re-run
// any time as a regression check.
//
// Usage:
//   1. Start the dev server (npm run dev, or the viora-web-3100 launch
//      config — port 3100). Set VERIFY_BASE_URL if running elsewhere.
//   2. npx tsx --env-file=.env scripts/verify-company-partnerships.ts
//
// NOTE: the retroactive-backfill script (prisma/backfill-company-
// partnerships.ts) is verified separately by running it directly against
// seeded historical task data — not exercised here, since it operates over
// the WHOLE database rather than PREFIX-scoped rows.

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3100';
const PREFIX = 'cpverify-';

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

async function getJson(path: string, cookie: string) {
  const res = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie } });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}
async function postJson(path: string, cookie: string, data: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}
async function patchJson(path: string, cookie: string, data: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'PATCH',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

let pass = 0;
let fail = 0;
function assert(cond: boolean, label: string) {
  if (cond) {
    pass++;
    console.log(`  ✅ ${label}`);
  } else {
    fail++;
    console.log(`  ❌ ${label}`);
  }
}

async function cleanup() {
  await prisma.notification.deleteMany({
    where: { OR: [{ userId: { startsWith: PREFIX } }, { companyId: { startsWith: PREFIX } }] },
  });
  await prisma.companyPartnership.deleteMany({ where: { operatorCompanyId: { startsWith: PREFIX } } });
  await prisma.session.deleteMany({ where: { token: { startsWith: PREFIX } } });
  await prisma.task.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.unit.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.property.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.user.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.company.deleteMany({ where: { id: { startsWith: PREFIX } } });
}

async function main() {
  console.log(`Verifying against ${BASE}\n`);
  await cleanup(); // in case a previous run was interrupted

  try {
    // ---- Seed ----
    const opCoA = await prisma.company.create({
      data: { id: `${PREFIX}op-a`, name: 'Verify Operator A', type: 'operator', status: 'active', contactName: 'Op A', contactEmail: `${PREFIX}op-a@example.com`, contactPhone: '0500000101' },
    });
    const opUserA = await prisma.user.create({
      data: { id: `${PREFIX}op-a-user`, name: 'Op A', email: `${PREFIX}op-a@example.com`, phone: '0500000102', role: 'operator', companyId: opCoA.id, isActive: true },
    });
    const opCoB = await prisma.company.create({
      data: { id: `${PREFIX}op-b`, name: 'Verify Operator B', type: 'operator', status: 'active', contactName: 'Op B', contactEmail: `${PREFIX}op-b@example.com`, contactPhone: '0500000103' },
    });
    const opUserB = await prisma.user.create({
      data: { id: `${PREFIX}op-b-user`, name: 'Op B', email: `${PREFIX}op-b@example.com`, phone: '0500000104', role: 'operator', companyId: opCoB.id, isActive: true },
    });
    const opCoC = await prisma.company.create({
      data: { id: `${PREFIX}op-c`, name: 'Verify Operator C', type: 'operator', status: 'active', contactName: 'Op C', contactEmail: `${PREFIX}op-c@example.com`, contactPhone: '0500000105' },
    });

    const ownerUser = await prisma.user.create({
      data: { id: `${PREFIX}owner`, name: 'Verify Owner', email: `${PREFIX}owner@example.com`, phone: '0500000002', role: 'owner', isActive: true },
    });

    async function makeCleaningCo(n: number) {
      const co = await prisma.company.create({
        data: { id: `${PREFIX}clean-${n}`, name: `Verify Cleaning Co ${n}`, type: 'cleaning', status: 'active', contactName: `Clean ${n}`, contactEmail: `${PREFIX}clean-${n}@example.com`, contactPhone: `05000002${n}0` },
      });
      const sup = await prisma.user.create({
        data: { id: `${PREFIX}clean-${n}-sup`, name: `Clean Supervisor ${n}`, email: `${PREFIX}clean-${n}-sup@example.com`, phone: `05000003${n}0`, role: 'cleaning_supervisor', companyId: co.id, isActive: true },
      });
      return { co, sup };
    }
    const clean1 = await makeCleaningCo(1);
    const clean2 = await makeCleaningCo(2);
    const clean3 = await makeCleaningCo(3);

    const propA = await prisma.property.create({
      data: { id: `${PREFIX}prop-a`, name: 'Verify Property A', nameAr: 'عقار أ', address: 'Test', city: 'Riyadh', type: 'apartment', ownerId: ownerUser.id, operatorId: opUserA.id, companyId: opCoA.id, totalUnits: 1 },
    });
    const unitA = await prisma.unit.create({
      data: { id: `${PREFIX}unit-a`, propertyId: propA.id, unitNumber: '1', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 100 },
    });
    const propB = await prisma.property.create({
      data: { id: `${PREFIX}prop-b`, name: 'Verify Property B', nameAr: 'عقار ب', address: 'Test', city: 'Riyadh', type: 'apartment', ownerId: ownerUser.id, operatorId: opUserB.id, companyId: opCoB.id, totalUnits: 1 },
    });
    const unitB = await prisma.unit.create({
      data: { id: `${PREFIX}unit-b`, propertyId: propB.id, unitNumber: '1', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 100 },
    });

    const opACookie = await mintCookie(opUserA.id);
    const opBCookie = await mintCookie(opUserB.id);
    const clean1Cookie = await mintCookie(clean1.sup.id);
    const clean2Cookie = await mintCookie(clean2.sup.id);
    const clean3Cookie = await mintCookie(clean3.sup.id);

    // =========================================================
    console.log('--- A. Zero partnerships -> cleaning task creation fully blocked ---');
    {
      const res = await postJson('/api/tasks', opACookie, {
        unitId: unitA.id, propertyId: propA.id, type: 'cleaning', title: 'Should be blocked', createdBy: opUserA.id,
        scheduledDate: new Date().toISOString(),
      });
      assert(res.status === 403, `POST cleaning task rejected pre-partnership (${res.status})`);
      assert(res.body?.error === 'no_approved_partnership', `error is no_approved_partnership (got ${res.body?.error})`);
    }

    console.log('\n--- B. Control: a general task is unaffected ---');
    let generalTaskA: { id: string } | null = null;
    {
      const res = await postJson('/api/tasks', opACookie, {
        unitId: unitA.id, propertyId: propA.id, type: 'general', title: 'General task, no gate', createdBy: opUserA.id,
        scheduledDate: new Date().toISOString(),
      });
      assert(res.status === 201, `POST general task succeeds unaffected (${res.status})`);
      generalTaskA = res.body?.data ?? null;
    }

    console.log('\n--- C. Operator sends a partnership request to Cleaning Co 1 ---');
    let reqA1: { id: string } | null = null;
    {
      const res = await postJson('/api/company-partnerships', opACookie, { executorCompanyId: clean1.co.id });
      assert(res.status === 201, `request created (${res.status})`);
      assert(res.body?.data?.status === 'pending', 'status is pending');
      reqA1 = res.body?.data ?? null;
    }
    {
      const r = await getJson('/api/company-partnerships?box=incoming', clean1Cookie);
      assert(r.body?.data?.some((x: { id: string }) => x.id === reqA1!.id), 'Cleaning Co 1 sees it in its incoming inbox');
    }
    {
      const r = await getJson('/api/company-partnerships?box=outgoing', opACookie);
      assert(r.body?.data?.some((x: { id: string }) => x.id === reqA1!.id), 'operator sees it in its outgoing box');
    }

    console.log('\n--- D. Duplicate pending request to the same company is rejected ---');
    {
      const res = await postJson('/api/company-partnerships', opACookie, { executorCompanyId: clean1.co.id });
      assert(res.status === 409 && res.body?.error === 'request_already_pending', `duplicate-pending rejected (${res.status}, ${res.body?.error})`);
    }

    console.log('\n--- E. Cleaning Co 1 approves ---');
    {
      const res = await patchJson(`/api/company-partnerships/${reqA1!.id}`, clean1Cookie, { action: 'approve' });
      assert(res.status === 200, `approve succeeded (${res.status})`);
      assert(res.body?.data?.status === 'approved', 'status is approved');
    }

    console.log('\n--- F. Cleaning task creation now succeeds and auto-assigns to the sole partner ---');
    let taskF: { id: string } | null = null;
    {
      const res = await postJson('/api/tasks', opACookie, {
        unitId: unitA.id, propertyId: propA.id, type: 'cleaning', title: 'Now allowed', createdBy: opUserA.id,
        scheduledDate: new Date().toISOString(),
      });
      assert(res.status === 201, `POST cleaning task now succeeds (${res.status})`);
      taskF = res.body?.data ?? null;
    }
    {
      const t = await prisma.task.findUnique({ where: { id: taskF!.id } });
      assert(t?.assigneeCompanyId === clean1.co.id, `assigneeCompanyId auto-populated to the sole partner (got ${t?.assigneeCompanyId})`);
    }

    console.log('\n--- G/H. Second approved partner (Cleaning Co 2) -> cap reached on a 3rd ---');
    let reqA2: { id: string } | null = null;
    {
      const res = await postJson('/api/company-partnerships', opACookie, { executorCompanyId: clean2.co.id });
      assert(res.status === 201, `2nd request created (${res.status})`);
      reqA2 = res.body?.data ?? null;
    }
    {
      const res = await patchJson(`/api/company-partnerships/${reqA2!.id}`, clean2Cookie, { action: 'approve' });
      assert(res.status === 200 && res.body?.data?.status === 'approved', `2nd approved (${res.status})`);
    }
    {
      const res = await postJson('/api/company-partnerships', opACookie, { executorCompanyId: clean3.co.id });
      assert(res.status === 409 && res.body?.error === 'partnership_cap_reached', `3rd request rejected at the cap (${res.status}, ${res.body?.error})`);
    }

    console.log('\n--- I. Directory reflects partnership status per company ---');
    {
      const r = await getJson('/api/companies/directory?type=cleaning', opACookie);
      const byId = new Map((r.body?.data ?? []).map((c: { id: string; partnershipStatus: string }) => [c.id, c.partnershipStatus]));
      assert(byId.get(clean1.co.id) === 'approved', `Cleaning Co 1 shows approved (got ${byId.get(clean1.co.id)})`);
      assert(byId.get(clean2.co.id) === 'approved', `Cleaning Co 2 shows approved (got ${byId.get(clean2.co.id)})`);
      assert(byId.get(clean3.co.id) === 'none', `Cleaning Co 3 shows none (got ${byId.get(clean3.co.id)})`);
    }
    {
      const r = await getJson('/api/company-partnerships/approved-executor-ids?type=cleaning', opACookie);
      const ids: string[] = r.body?.data ?? [];
      assert(ids.includes(clean1.co.id) && ids.includes(clean2.co.id) && ids.length === 2, `approved-executor-ids returns exactly [clean1, clean2] (got ${JSON.stringify(ids)})`);
    }

    console.log('\n--- J. Assigning to a NON-partner company is rejected ---');
    {
      const res = await postJson('/api/tasks', opACookie, {
        unitId: unitA.id, propertyId: propA.id, type: 'cleaning', title: 'Bad assignee', createdBy: opUserA.id,
        scheduledDate: new Date().toISOString(), assignedTo: clean3.sup.id,
      });
      assert(res.status === 403 && res.body?.error === 'assignee_not_partner', `non-partner assignee rejected (${res.status}, ${res.body?.error})`);
    }

    console.log('\n--- K. Retyping an existing general task onto cleaning is gated too ---');
    {
      // Operator B has ZERO partnerships — retyping its general task should
      // hit the same wall PATCH /api/tasks/[id] enforces on a type change.
      const generalB = await prisma.task.create({
        data: { id: `${PREFIX}task-b-general`, type: 'general', unitId: unitB.id, propertyId: propB.id, companyId: opCoB.id, status: 'new', priority: 'medium', title: 'General B', createdBy: opUserB.id, scheduledDate: new Date() },
      });
      const res = await patchJson(`/api/tasks/${generalB.id}`, opBCookie, { type: 'cleaning' });
      assert(res.status === 403 && res.body?.error === 'no_approved_partnership', `retype onto cleaning blocked for zero-partnership operator (${res.status}, ${res.body?.error})`);
    }
    {
      // Sanity: operator A's own general task CAN be retyped onto cleaning —
      // it already has 2 approved partners, and the sole-partner auto-assign
      // doesn't apply (2 partners, no assignee given), so it should just
      // succeed with no assignee.
      const res = await patchJson(`/api/tasks/${generalTaskA!.id}`, opACookie, { type: 'cleaning' });
      assert(res.status === 200, `retype onto cleaning succeeds for a partnered operator (${res.status})`);
    }

    console.log('\n--- L. Ending one of two partners leaves the other usable ---');
    {
      const res = await patchJson(`/api/company-partnerships/${reqA2!.id}`, opACookie, { action: 'end' });
      assert(res.status === 200 && res.body?.data?.status === 'ended', `operator ends the Cleaning Co 2 partnership (${res.status})`);
    }
    {
      const r = await getJson('/api/company-partnerships/approved-executor-ids?type=cleaning', opACookie);
      const ids: string[] = r.body?.data ?? [];
      assert(ids.length === 1 && ids[0] === clean1.co.id, `exactly one approved partner remains (got ${JSON.stringify(ids)})`);
    }
    {
      const res = await postJson('/api/tasks', opACookie, {
        unitId: unitA.id, propertyId: propA.id, type: 'cleaning', title: 'After ending one partner', createdBy: opUserA.id,
        scheduledDate: new Date().toISOString(),
      });
      assert(res.status === 201, `task creation still succeeds via the remaining partner (${res.status})`);
      const t = await prisma.task.findUnique({ where: { id: res.body?.data?.id } });
      assert(t?.assigneeCompanyId === clean1.co.id, `auto-assigned to the one remaining partner (got ${t?.assigneeCompanyId})`);
    }

    console.log('\n--- M. Approve-time cap defence (auto-reject if approving would exceed the cap) ---');
    {
      // Simulate an over-cap state the way only a backfill or a genuine race
      // could produce: 3 pending rows for the SAME (operator, type) written
      // directly via Prisma, bypassing the POST route's creation-time cap.
      const r1 = await prisma.companyPartnership.create({ data: { operatorCompanyId: opCoC.id, executorCompanyId: clean1.co.id, executorType: 'cleaning', requestedById: opUserA.id } });
      const r2 = await prisma.companyPartnership.create({ data: { operatorCompanyId: opCoC.id, executorCompanyId: clean2.co.id, executorType: 'cleaning', requestedById: opUserA.id } });
      const r3 = await prisma.companyPartnership.create({ data: { operatorCompanyId: opCoC.id, executorCompanyId: clean3.co.id, executorType: 'cleaning', requestedById: opUserA.id } });

      const res1 = await patchJson(`/api/company-partnerships/${r1.id}`, clean1Cookie, { action: 'approve' });
      assert(res1.status === 200 && res1.body?.data?.status === 'approved', `1st of 3 approves cleanly (${res1.status}, ${res1.body?.data?.status})`);
      const res2 = await patchJson(`/api/company-partnerships/${r2.id}`, clean2Cookie, { action: 'approve' });
      assert(res2.status === 200 && res2.body?.data?.status === 'approved', `2nd of 3 approves cleanly (${res2.status}, ${res2.body?.data?.status})`);
      const res3 = await patchJson(`/api/company-partnerships/${r3.id}`, clean3Cookie, { action: 'approve' });
      assert(res3.status === 200 && res3.body?.data?.status === 'rejected', `3rd is auto-rejected instead of exceeding the cap (${res3.status}, ${res3.body?.data?.status})`);

      const approvedCount = await prisma.companyPartnership.count({ where: { operatorCompanyId: opCoC.id, executorType: 'cleaning', status: 'approved' } });
      assert(approvedCount === 2, `operator C ends up with exactly 2 approved, never 3 (got ${approvedCount})`);
    }

    console.log('\n--- N. Withdraw + reject lifecycle ---');
    {
      const req = await prisma.companyPartnership.create({ data: { operatorCompanyId: opCoC.id, executorCompanyId: clean1.co.id, executorType: 'maintenance', requestedById: opUserA.id } });
      // (cleaning cap is full for C, but this is a MAINTENANCE row — independent cap.)
      const res = await patchJson(`/api/company-partnerships/${req.id}`, opACookie, { action: 'withdraw' });
      assert(res.status === 200 && res.body?.data?.status === 'withdrawn', `requester can withdraw a pending request (${res.status})`);
    }
    {
      const res = await postJson('/api/company-partnerships', opBCookie, { executorCompanyId: clean3.co.id });
      const reqId = res.body?.data?.id;
      const rejectRes = await patchJson(`/api/company-partnerships/${reqId}`, clean3Cookie, { action: 'reject' });
      assert(rejectRes.status === 200 && rejectRes.body?.data?.status === 'rejected', `executor can reject a pending request (${rejectRes.status})`);
    }
  } finally {
    console.log('\n--- Cleanup ---');
    await cleanup();
    console.log('Cleaned up all verification data.');
  }

  console.log(`\n${pass} passed, ${fail} failed.`);
  process.exit(fail > 0 ? 1 : 0);
}

main()
  .catch((err) => {
    console.error('❌', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
