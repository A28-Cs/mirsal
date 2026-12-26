// VIORA — live end-to-end verification of the 2026-08-20 permission model:
//
//   1. Owner creation is OPERATOR-EXCLUSIVE — every other door (admin Add
//      User, admin staff tab, public /register with type 'owner', role
//      conversion via PATCH /api/users/[id]) is closed, and the operator
//      flow stamps User.managedByCompanyId so the new owner is linked to the
//      creating company from the first moment.
//   2. The operator manages ITS owners only — edits are limited to contact
//      fields + isActive, never role/companyId, never another company's
//      owner, never DELETE.
//   3. An operator can FOUND a cleaning/maintenance company via
//      POST /api/companies/executor: Company + supervisor + an auto-approved
//      CompanyPartnership (autoCreated) in one transaction, still capped.
//   4. Owner data isolation: an owner reads ONLY their own reports/
//      financials/data — IDOR attempts against another owner's ids come back
//      empty or 403, and the operating company's internal surfaces
//      (companies list, automations, users, partnerships) are closed.
//   5. The owner workspace is REPORTS + FINANCIALS ONLY — bookings,
//      properties, units, calendar, payments and the store left it, so every
//      revoked API answers 403 while the reads the two report pages still
//      fold client-side keep answering 200; and GET /api/dashboard tells an
//      owner which operating company they are affiliated with.
//   6. «دخول كحساب المالك» — an operating company can act as ITS OWN owners
//      to troubleshoot, and nobody else's; the return path always works.
//
// Self-contained and self-cleaning: creates isolated test data (static ids
// prefixed `ovrbac-`; API-created rows tracked and deleted in `finally`)
// against a RUNNING dev server. Mirrors verify-company-partnerships.ts.
//
// Usage:
//   1. Start the dev server (npm run dev — port 3100). Set VERIFY_BASE_URL
//      if running elsewhere.
//   2. npx tsx --env-file=.env scripts/verify-owner-rbac.ts

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3100';
const PREFIX = 'ovrbac-';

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

async function call(method: string, path: string, cookie: string | null, data?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const body = await res.json().catch(() => null);
  // Set-Cookie is only needed by the impersonation section (J), which has to
  // replay the minted viora_impersonate cookie on the follow-up requests.
  const setCookie = res.headers.getSetCookie?.() ?? [];
  return { status: res.status, body, setCookie };
}
const getJson = (p: string, c: string | null) => call('GET', p, c);
const postJson = (p: string, c: string | null, d: unknown) => call('POST', p, c, d);
const patchJson = (p: string, c: string | null, d: unknown) => call('PATCH', p, c, d);
const deleteJson = (p: string, c: string | null) => call('DELETE', p, c);

/** Pull the `viora_impersonate=…` pair out of a response's Set-Cookie headers. */
function impersonationCookie(setCookie: string[]): string | null {
  const hit = setCookie.find((c) => c.startsWith('viora_impersonate='));
  if (!hit) return null;
  const pair = hit.split(';')[0];
  // An empty value means the cookie was cleared, not set.
  return pair.endsWith('=') ? null : pair;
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

// Rows created THROUGH the API get cuid ids (no prefix) — tracked here and
// removed in cleanup alongside the PREFIX-scoped seed rows.
const dyn = {
  userIds: [] as string[],
  companyIds: [] as string[],
};

async function cleanup() {
  const userIds = dyn.userIds;
  const companyIds = dyn.companyIds;
  await prisma.notification.deleteMany({
    where: {
      OR: [
        { userId: { startsWith: PREFIX } },
        { companyId: { startsWith: PREFIX } },
        ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ...(companyIds.length ? [{ companyId: { in: companyIds } }] : []),
      ],
    },
  });
  await prisma.companyPartnership.deleteMany({
    where: {
      OR: [
        { operatorCompanyId: { startsWith: PREFIX } },
        ...(companyIds.length ? [{ executorCompanyId: { in: companyIds } }] : []),
      ],
    },
  });
  await prisma.session.deleteMany({ where: { token: { startsWith: PREFIX } } });
  await prisma.ownerAccount.deleteMany({ where: { bookingId: { startsWith: PREFIX } } });
  await prisma.transfer.deleteMany({ where: { companyId: { startsWith: PREFIX } } });
  await prisma.transaction.deleteMany({
    where: {
      OR: [
        { companyId: { startsWith: PREFIX } },
        { propertyId: { startsWith: PREFIX } },
        { counterpartyId: { startsWith: PREFIX } },
      ],
    },
  });
  await prisma.commissionRule.deleteMany({ where: { companyId: { startsWith: PREFIX } } });
  await prisma.payment.deleteMany({ where: { bookingId: { startsWith: PREFIX } } });
  await prisma.message.deleteMany({ where: { bookingId: { startsWith: PREFIX } } });
  await prisma.task.deleteMany({ where: { propertyId: { startsWith: PREFIX } } });
  await prisma.booking.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.unit.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.property.deleteMany({ where: { id: { startsWith: PREFIX } } });
  // Defensive: an API-created owner should carry NO billing shell any more
  // (2026-08-24), but clean one up if a regression somehow creates one.
  if (userIds.length) {
    await prisma.subscription.deleteMany({ where: { company: { ownerUserId: { in: userIds } } } });
    await prisma.company.deleteMany({ where: { ownerUserId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  if (companyIds.length) {
    await prisma.user.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
  }
  await prisma.user.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.company.deleteMany({ where: { id: { startsWith: PREFIX } } });
}

async function main() {
  console.log(`Verifying against ${BASE}\n`);
  await cleanup(); // in case a previous run was interrupted

  try {
    // ---- Seed ----
    const opCoA = await prisma.company.create({
      data: { id: `${PREFIX}op-a`, name: 'RBAC Operator A', type: 'operator', status: 'active', contactName: 'Op A', contactEmail: `${PREFIX}op-a@example.com`, contactPhone: '0500000101' },
    });
    const opUserA = await prisma.user.create({
      data: { id: `${PREFIX}op-a-user`, name: 'RBAC Op A', email: `${PREFIX}op-a@example.com`, phone: '0500000102', role: 'operator', companyId: opCoA.id, isActive: true },
    });
    const opCoB = await prisma.company.create({
      data: { id: `${PREFIX}op-b`, name: 'RBAC Operator B', type: 'operator', status: 'active', contactName: 'Op B', contactEmail: `${PREFIX}op-b@example.com`, contactPhone: '0500000103' },
    });
    const opUserB = await prisma.user.create({
      data: { id: `${PREFIX}op-b-user`, name: 'RBAC Op B', email: `${PREFIX}op-b@example.com`, phone: '0500000104', role: 'operator', companyId: opCoB.id, isActive: true },
    });
    const adminUser = await prisma.user.create({
      data: { id: `${PREFIX}admin`, name: 'RBAC Admin', email: `${PREFIX}admin@example.com`, phone: '0500000105', role: 'admin', isActive: true },
    });
    const cleanCo = await prisma.company.create({
      data: { id: `${PREFIX}clean-x`, name: 'RBAC Cleaning X', type: 'cleaning', status: 'active', contactName: 'Clean X', contactEmail: `${PREFIX}clean-x@example.com`, contactPhone: '0500000106' },
    });
    const cleanSup = await prisma.user.create({
      data: { id: `${PREFIX}clean-x-sup`, name: 'RBAC Clean Sup', email: `${PREFIX}clean-x-sup@example.com`, phone: '0500000107', role: 'cleaning_supervisor', companyId: cleanCo.id, isActive: true },
    });

    // Two legacy owners with property/financial trails under different
    // operators — the isolation fixtures.
    const ownerX = await prisma.user.create({
      data: { id: `${PREFIX}owner-x`, name: 'RBAC Owner X', email: `${PREFIX}owner-x@example.com`, phone: '0500000108', role: 'owner', isActive: true },
    });
    const ownerY = await prisma.user.create({
      data: { id: `${PREFIX}owner-y`, name: 'RBAC Owner Y', email: `${PREFIX}owner-y@example.com`, phone: '0500000109', role: 'owner', isActive: true },
    });
    // A legacy STAFF-linked owner (old staff-tab convention: companyId = the
    // operator's company) — the operator edit branch must accept them too.
    const ownerLegacy = await prisma.user.create({
      data: { id: `${PREFIX}owner-legacy`, name: 'RBAC Owner Legacy', email: `${PREFIX}owner-legacy@example.com`, phone: '0500000110', role: 'owner', companyId: opCoA.id, isActive: true },
    });
    // An owner with no link at all — no managedByCompanyId, no company, no
    // properties. The «غير مرتبط بشركة تشغيل حالياً» state (section I).
    const ownerBare = await prisma.user.create({
      data: { id: `${PREFIX}owner-bare`, name: 'RBAC Owner Bare', email: `${PREFIX}owner-bare@example.com`, phone: '0500000111', role: 'owner', isActive: true },
    });

    const propX = await prisma.property.create({
      data: { id: `${PREFIX}prop-x`, name: 'RBAC Prop X', nameAr: 'عقار س', address: 'Test', city: 'Riyadh', type: 'apartment', ownerId: ownerX.id, operatorId: opUserA.id, companyId: opCoA.id, totalUnits: 1 },
    });
    const unitX = await prisma.unit.create({
      data: { id: `${PREFIX}unit-x`, propertyId: propX.id, unitNumber: '1', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 100 },
    });
    const propY = await prisma.property.create({
      data: { id: `${PREFIX}prop-y`, name: 'RBAC Prop Y', nameAr: 'عقار ص', address: 'Test', city: 'Riyadh', type: 'apartment', ownerId: ownerY.id, operatorId: opUserB.id, companyId: opCoB.id, totalUnits: 1 },
    });
    const unitY = await prisma.unit.create({
      data: { id: `${PREFIX}unit-y`, propertyId: propY.id, unitNumber: '1', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 100 },
    });

    const now = new Date();
    const bookingX = await prisma.booking.create({
      data: { id: `${PREFIX}bk-x`, guestName: 'Guest X', guestPhone: '0555000001', source: 'manual', status: 'confirmed', checkIn: now, checkOut: new Date(now.getTime() + 86400_000), totalAmount: 500, nightsCount: 1, unitId: unitX.id, propertyId: propX.id, ownerId: ownerX.id, operatorId: opUserA.id },
    });
    const bookingY = await prisma.booking.create({
      data: { id: `${PREFIX}bk-y`, guestName: 'Guest Y', guestPhone: '0555000002', source: 'manual', status: 'confirmed', checkIn: now, checkOut: new Date(now.getTime() + 86400_000), totalAmount: 700, nightsCount: 1, unitId: unitY.id, propertyId: propY.id, ownerId: ownerY.id, operatorId: opUserB.id },
    });
    await prisma.transaction.createMany({
      data: [
        { type: 'revenue', amount: 500, description: 'X revenue', category: 'booking', date: now, ownerId: ownerX.id, propertyId: propX.id, companyId: opCoA.id },
        { type: 'revenue', amount: 700, description: 'Y revenue', category: 'booking', date: now, ownerId: ownerY.id, propertyId: propY.id, companyId: opCoB.id },
        { type: 'adjustment', amount: 50, description: 'X adjustment', category: 'adjust', date: now, companyId: opCoA.id, counterpartyType: 'owner', counterpartyId: ownerX.id },
        { type: 'adjustment', amount: 60, description: 'Y adjustment', category: 'adjust', date: now, companyId: opCoB.id, counterpartyType: 'owner', counterpartyId: ownerY.id },
      ],
    });
    await prisma.ownerAccount.createMany({
      data: [
        { ownerId: ownerX.id, bookingId: bookingX.id, propertyId: propX.id, grossAmount: 500, commission: 50, expenses: 0, netPayable: 450, companyId: opCoA.id },
        { ownerId: ownerY.id, bookingId: bookingY.id, propertyId: propY.id, grossAmount: 700, commission: 70, expenses: 0, netPayable: 630, companyId: opCoB.id },
      ],
    });
    await prisma.transfer.create({
      data: { type: 'owner_settlement', status: 'completed', amount: 630, fromAccount: 'operating', toAccount: 'owner-payout', ownerId: ownerY.id, companyId: opCoB.id, description: 'Y settlement' },
    });
    await prisma.commissionRule.createMany({
      data: [
        { name: 'X rule', basis: 'percentage', rate: 10, ownerId: ownerX.id, companyId: opCoA.id },
        { name: 'Y rule', basis: 'percentage', rate: 12, ownerId: ownerY.id, companyId: opCoB.id },
        { name: 'A default rule', basis: 'percentage', rate: 15, companyId: opCoA.id },
      ],
    });
    await prisma.message.createMany({
      data: [
        { channel: 'email', status: 'sent', to: 'guest-x@example.com', subject: 'X mail', body: 'for X booking', bookingId: bookingX.id },
        { channel: 'email', status: 'sent', to: 'guest-y@example.com', subject: 'Y mail', body: 'for Y booking', bookingId: bookingY.id },
      ],
    });

    const opACookie = await mintCookie(opUserA.id);
    const opBCookie = await mintCookie(opUserB.id);
    const adminCookie = await mintCookie(adminUser.id);
    const ownerXCookie = await mintCookie(ownerX.id);
    const ownerBareCookie = await mintCookie(ownerBare.id);
    const cleanSupCookie = await mintCookie(cleanSup.id);

    // =========================================================
    console.log('--- A. Owner creation is operator-exclusive ---');
    {
      const res = await postJson('/api/users', adminCookie, { name: 'Try Owner', email: `${PREFIX}try1@example.com`, phone: '0555000010', role: 'owner' });
      assert(res.status === 403, `admin cannot create an owner (${res.status})`);
    }
    {
      const res = await postJson('/api/users', cleanSupCookie, { name: 'Try Owner', email: `${PREFIX}try2@example.com`, phone: '0555000011', role: 'owner' });
      assert(res.status === 403, `cleaning supervisor cannot create an owner (${res.status})`);
    }
    {
      const res = await postJson('/api/users', ownerXCookie, { name: 'Try Owner', email: `${PREFIX}try3@example.com`, phone: '0555000012', role: 'owner' });
      assert(res.status === 403, `an owner cannot create any user (${res.status})`);
    }
    {
      const res = await postJson('/api/companies', null, { type: 'owner', name: 'Self Owner', contactName: 'Self Owner', contactEmail: `${PREFIX}self@example.com`, contactPhone: '0555000013' });
      assert(res.status === 400 && res.body?.error === 'invalid_type', `public owner self-registration refused (${res.status}, ${res.body?.error})`);
    }
    {
      const res = await postJson(`/api/companies/${opCoA.id}/staff`, adminCookie, { name: 'Staff Owner', email: `${PREFIX}staffowner@example.com`, phone: '0555000014', role: 'owner' });
      assert(res.status === 400 && res.body?.error === 'role_not_allowed_for_type', `admin staff tab no longer creates owners (${res.status}, ${res.body?.error})`);
    }
    {
      const res = await patchJson(`/api/users/${cleanSup.id}`, adminCookie, { role: 'owner' });
      assert(res.status === 403 && res.body?.error === 'owner_creation_operator_only', `role conversion INTO owner blocked even for admin (${res.status}, ${res.body?.error})`);
    }

    console.log('\n--- B. Operator creates an owner -> auto-linked to its company ---');
    let newOwner: { id: string } | null = null;
    {
      const res = await postJson('/api/users', opACookie, { name: 'مالك جديد', email: `${PREFIX}new-owner@example.com`, phone: '0555000015', role: 'owner' });
      assert(res.status === 201, `operator A creates an owner (${res.status})`);
      newOwner = res.body?.data ?? null;
      if (newOwner) dyn.userIds.push(newOwner.id);
    }
    if (newOwner) {
      const row = await prisma.user.findUnique({ where: { id: newOwner.id } });
      assert(row?.managedByCompanyId === opCoA.id, `managedByCompanyId stamped with the creating company (got ${row?.managedByCompanyId})`);
      // 2026-08-24: owners are never billed — no billing-shell Company or
      // Subscription is created any more (lib/subscriptions/owner-billing.ts
      // was retired; see lib/api-permissions.ts COMPANY_MANAGERS).
      const shell = await prisma.company.findFirst({ where: { ownerUserId: newOwner.id } });
      assert(!shell, `no billing-shell company is created for an operator-created owner (found ${shell?.id})`);
      assert(row?.companyId === null, `an operator-created owner has no companyId at all (got ${row?.companyId})`);
      {
        const r = await getJson('/api/users', opACookie);
        assert(Array.isArray(r.body?.data) && r.body.data.some((u: { id: string }) => u.id === newOwner!.id), 'operator A sees the new owner in its users list');
      }
      {
        const r = await getJson(`/api/companies/${opCoA.id}/owners`, opACookie);
        assert(r.body?.data?.owners?.some((o: { owner: { id: string } }) => o.owner.id === newOwner!.id), 'new owner appears in operator A\'s الملاك الشركاء');
      }
      {
        const r = await getJson(`/api/companies/${opCoB.id}/owners`, opBCookie);
        assert(!r.body?.data?.owners?.some((o: { owner: { id: string } }) => o.owner.id === newOwner!.id), 'operator B does NOT see A\'s new owner');
      }
    }

    console.log('\n--- C. Operator manages ITS owners only (limited fields) ---');
    if (newOwner) {
      {
        const res = await patchJson(`/api/users/${newOwner.id}`, opACookie, { name: 'مالك معدّل', phone: '0555000016' });
        assert(res.status === 200 && res.body?.data?.name === 'مالك معدّل', `operator A edits its owner's contact fields (${res.status})`);
      }
      {
        const res = await patchJson(`/api/users/${newOwner.id}`, opACookie, { role: 'admin' });
        assert(res.status === 403, `operator cannot change an owner's role (${res.status})`);
      }
      {
        const res = await patchJson(`/api/users/${newOwner.id}`, opACookie, { companyId: opCoA.id });
        assert(res.status === 403, `operator cannot rewire an owner's companyId (${res.status})`);
      }
      {
        const res = await patchJson(`/api/users/${newOwner.id}`, opBCookie, { name: 'hijack' });
        assert(res.status === 403, `operator B cannot edit A's owner (${res.status})`);
      }
      {
        const res = await deleteJson(`/api/users/${newOwner.id}`, opACookie);
        assert(res.status === 403, `operator cannot DELETE an owner — admin-only (${res.status})`);
      }
      {
        const res = await patchJson(`/api/users/${opUserB.id}`, opACookie, { name: 'nope' });
        assert(res.status === 403, `operator cannot edit a non-owner account (${res.status})`);
      }
      {
        const res = await patchJson(`/api/users/${ownerLegacy.id}`, opACookie, { isActive: false });
        assert(res.status === 200 && res.body?.data?.isActive === false, `legacy staff-linked owner (companyId) still editable by its operator (${res.status})`);
      }
    }

    console.log('\n--- D. Operator founds a cleaning company -> automatic ACTIVE partnership ---');
    let founded: { company?: { id: string }; supervisor?: { id: string }; partnership?: { id: string; status: string; autoCreated: boolean } } = {};
    {
      const res = await postJson('/api/companies/executor', opACookie, {
        type: 'cleaning', name: 'شركة النظافة المؤسسة', contactName: 'مشرف النظافة', contactEmail: `${PREFIX}founded-clean@example.com`, contactPhone: '0555000017',
      });
      assert(res.status === 201, `executor company created (${res.status})`);
      founded = res.body?.data ?? {};
      if (founded.company?.id) dyn.companyIds.push(founded.company.id);
      assert(founded.partnership?.status === 'approved', `partnership is approved immediately (got ${founded.partnership?.status})`);
      assert(founded.partnership?.autoCreated === true, 'partnership is flagged autoCreated');
    }
    if (founded.company?.id && founded.supervisor?.id) {
      const co = await prisma.company.findUnique({ where: { id: founded.company.id } });
      assert(co?.type === 'cleaning' && co?.status === 'active', `founded company is active cleaning (got ${co?.type}/${co?.status})`);
      const sup = await prisma.user.findUnique({ where: { id: founded.supervisor.id } });
      assert(sup?.role === 'cleaning_supervisor' && sup?.companyId === founded.company.id, 'supervisor account created inside the new company');
      {
        const r = await getJson('/api/company-partnerships/approved-executor-ids?type=cleaning', opACookie);
        assert(Array.isArray(r.body?.data) && r.body.data.includes(founded.company.id), 'approved-executor-ids includes the founded company');
      }
      {
        const r = await getJson('/api/company-partnerships/approved-executor-ids?type=cleaning', opBCookie);
        assert(!(r.body?.data ?? []).includes(founded.company.id), 'operator B holds NO partnership with A\'s founded company');
      }
      {
        const res = await postJson('/api/tasks', opACookie, {
          unitId: unitX.id, propertyId: propX.id, type: 'cleaning', title: 'Auto-assign check', createdBy: opUserA.id,
          scheduledDate: new Date().toISOString(),
        });
        assert(res.status === 201, `cleaning task creation passes the partnership gate (${res.status})`);
        const t = res.body?.data?.id ? await prisma.task.findUnique({ where: { id: res.body.data.id } }) : null;
        assert(t?.assigneeCompanyId === founded.company.id, `task auto-assigned to the sole (founded) partner (got ${t?.assigneeCompanyId})`);
      }
      {
        const notif = await prisma.notification.findFirst({
          where: { userId: founded.supervisor.id, type: 'company_partnership_approved' },
        });
        assert(!!notif, 'the new supervisor got a personal partnership notification');
      }
    }

    console.log('\n--- E. Founding respects the cap + closes its doors ---');
    {
      const res = await postJson('/api/companies/executor', opACookie, {
        type: 'cleaning', name: 'Founded 2', contactName: 'Sup 2', contactEmail: `${PREFIX}founded-2@example.com`, contactPhone: '0555000018',
      });
      assert(res.status === 201, `second cleaning company still under the cap (${res.status})`);
      if (res.body?.data?.company?.id) dyn.companyIds.push(res.body.data.company.id);
    }
    {
      const res = await postJson('/api/companies/executor', opACookie, {
        type: 'cleaning', name: 'Founded 3', contactName: 'Sup 3', contactEmail: `${PREFIX}founded-3@example.com`, contactPhone: '0555000019',
      });
      assert(res.status === 409 && res.body?.error === 'partnership_cap_reached', `third refused at the cap (${res.status}, ${res.body?.error})`);
    }
    {
      const res = await postJson('/api/companies/executor', ownerXCookie, { type: 'cleaning', name: 'x', contactName: 'x', contactEmail: `${PREFIX}x1@example.com`, contactPhone: '05' });
      assert(res.status === 403, `an owner cannot found an executor company (${res.status})`);
    }
    {
      const res = await postJson('/api/companies/executor', cleanSupCookie, { type: 'cleaning', name: 'x', contactName: 'x', contactEmail: `${PREFIX}x2@example.com`, contactPhone: '05' });
      assert(res.status === 403, `a supervisor cannot found an executor company (${res.status})`);
    }
    {
      const res = await postJson('/api/companies/executor', adminCookie, { type: 'cleaning', name: 'x', contactName: 'x', contactEmail: `${PREFIX}x3@example.com`, contactPhone: '05' });
      assert(res.status === 403, `admin session is not an operator -> refused by the handler (${res.status})`);
    }
    {
      const res = await postJson('/api/companies/executor', opBCookie, {
        type: 'maintenance', name: 'Founded M', contactName: 'Sup M', contactEmail: `${PREFIX}founded-clean@example.com`, contactPhone: '0555000020',
      });
      assert(res.status === 409 && res.body?.error === 'email_already_registered', `duplicate manager email refused (${res.status}, ${res.body?.error})`);
    }

    console.log('\n--- F. Owner sees ONLY their own data (isolation / IDOR) ---');
    {
      const r = await getJson('/api/properties', ownerXCookie);
      const ids = (r.body?.data ?? []).map((p: { id: string }) => p.id);
      assert(ids.includes(propX.id) && !ids.includes(propY.id), 'properties: own only');
    }
    {
      const r = await getJson('/api/transactions', ownerXCookie);
      const rows = r.body?.data ?? [];
      assert(rows.some((t: { description: string }) => t.description === 'X revenue') && !rows.some((t: { description: string }) => t.description === 'Y revenue'), 'transactions: own only');
    }
    {
      const r = await getJson('/api/owner-accounts', ownerXCookie);
      const rows = r.body?.data ?? [];
      assert(rows.length === 1 && rows[0]?.ownerId === ownerX.id, `owner-accounts: own row only (${rows.length})`);
    }
    {
      const r = await getJson(`/api/finance/party-accounts/${ownerY.id}?type=owner`, ownerXCookie);
      assert(r.status === 403, `party-accounts drill-down for ANOTHER owner refused (${r.status})`);
    }
    {
      // 2026-08-20: payments and guest messaging left the owner workspace
      // entirely (see section I) — the IDOR is now closed at the proxy, one
      // step earlier than the row scoping that used to blank these out.
      const r = await getJson(`/api/payments?bookingId=${bookingY.id}`, ownerXCookie);
      assert(r.status === 403, `payments IDOR via bookingId: refused outright (${r.status})`);
    }
    {
      const r = await getJson(`/api/messages?bookingId=${bookingY.id}`, ownerXCookie);
      assert(r.status === 403, `messages IDOR via bookingId: refused outright (${r.status})`);
    }
    {
      const r = await getJson('/api/transfers', ownerXCookie);
      const rows = r.body?.data ?? [];
      assert(rows.length === 0, `transfers: Y's settlement invisible to X (${rows.length})`);
    }
    {
      const r = await getJson('/api/finance/adjustments', ownerXCookie);
      const rows = r.body?.data ?? [];
      assert(rows.some((t: { description: string }) => t.description === 'X adjustment') && !rows.some((t: { description: string }) => t.description === 'Y adjustment'), 'adjustments: own counterparty rows only');
    }
    {
      const r = await getJson('/api/commission-rules', ownerXCookie);
      const names = (r.body?.data ?? []).map((x: { name: string }) => x.name);
      assert(names.includes('X rule') && !names.includes('Y rule') && !names.includes('A default rule'), `commission rules: only rules targeting X (got ${names.join(',')})`);
    }

    console.log('\n--- G. Operating-company internals are closed to owners ---');
    for (const [path, label] of [
      ['/api/companies', 'companies onboarding list'],
      ['/api/automations', 'automation rules'],
      ['/api/automations/logs', 'automation logs'],
      ['/api/users', 'users directory'],
      ['/api/company-partnerships?box=outgoing', 'company partnerships'],
      ['/api/companies/directory?type=cleaning', 'executor directory'],
    ] as const) {
      const r = await getJson(path, ownerXCookie);
      assert(r.status === 403, `owner GET ${label} -> 403 (${r.status})`);
    }
    {
      const r = await postJson('/api/transfers', ownerXCookie, { type: 'internal', amount: 5, fromAccount: 'a', toAccount: 'b' });
      assert(r.status === 403, `owner cannot move money (${r.status})`);
    }
    {
      const r = await getJson('/api/messages', opACookie);
      const rows = r.body?.data ?? [];
      assert(rows.some((m: { subject?: string }) => m.subject === 'X mail') && !rows.some((m: { subject?: string }) => m.subject === 'Y mail'), 'operator A messages: own company\'s bookings only');
    }
    {
      const r = await postJson('/api/messages', opACookie, { channel: 'email', to: 'x@example.com', body: 'hi', bookingId: bookingY.id });
      assert(r.status === 403, `operator cannot attach a message to another tenant's booking (${r.status})`);
    }
    {
      const r = await getJson('/api/transfers', opACookie);
      const rows = r.body?.data ?? [];
      assert(!rows.some((t: { description?: string }) => t.description === 'Y settlement'), 'operator A transfers: B\'s settlement invisible');
    }

    // Property assignment is DIRECT — the owner<->operator approval handshake
    // (PropertyAssignmentRequest) was removed on 2026-08-20, since the
    // operating company now creates and manages its owners itself. These
    // assertions moved here from the deleted verify-assignment-flow.ts.
    console.log('\n--- H. Property assignment links instantly (no handshake) ---');
    {
      // The owner self-service property flow was retired on 2026-08-20 with
      // the rest of the owner's operational workspace («المالك مش هيعمل أي
      // حاجة»): registering a property, and moving it between operating
      // companies, is operator/admin work now. The proxy refuses before the
      // ownerSelfRegistered branch in the handler is ever reached.
      const r = await postJson('/api/properties', ownerXCookie, {
        id: `${PREFIX}prop-nope`, name: 'RBAC Prop Nope', nameAr: 'عقار لا', address: 'Test',
        city: 'Riyadh', type: 'apartment', companyId: opCoB.id,
      });
      assert(r.status === 403, `owner can no longer self-register a property (${r.status})`);
    }
    // A pre-existing owner-self-registered row, seeded directly: the flag is a
    // SEPARATE, permanent owner+admin-exclusive lock that outlived both the
    // handshake and the self-registration flow, and must still hold.
    const propH = await prisma.property.create({
      data: {
        id: `${PREFIX}prop-h`, name: 'RBAC Prop H', nameAr: 'عقار ه', address: 'Test', city: 'Riyadh',
        type: 'apartment', ownerId: ownerX.id, operatorId: opUserB.id, companyId: opCoB.id,
        totalUnits: 0, ownerSelfRegistered: true,
      },
    });
    {
      // The decisive post-handshake behaviour: nothing to approve, the link is
      // simply live.
      const r = await getJson('/api/properties', opBCookie);
      const ids = (r.body?.data ?? []).map((p: { id: string }) => p.id);
      assert(ids.includes(propH.id), 'the operating company sees a linked property right away, with nothing to approve');
    }
    {
      const r = await patchJson(`/api/properties/${propH.id}`, opBCookie, { name: 'hack' });
      assert(r.status === 403, `operator cannot edit an owner-self-registered property (${r.status})`);
    }
    {
      const r = await patchJson(`/api/properties/${propH.id}`, ownerXCookie, { companyId: opCoA.id });
      assert(r.status === 403, `owner can no longer move their property between operators (${r.status})`);
      const row = await prisma.property.findUnique({ where: { id: propH.id } });
      assert(row?.companyId === opCoB.id, 'the property stayed where it was');
    }
    {
      // The operating company registers properties FOR its owners — the flow
      // that replaced owner self-registration.
      const r = await postJson('/api/properties', opACookie, {
        id: `${PREFIX}prop-i`, name: 'RBAC Prop I', nameAr: 'عقار ي', address: 'Test',
        city: 'Riyadh', type: 'apartment', ownerId: ownerX.id, operatorId: opUserA.id,
      });
      assert(r.status === 201, `operator registers a property for its owner (${r.status})`);
      const row = await prisma.property.findUnique({ where: { id: `${PREFIX}prop-i` } });
      assert(row?.ownerId === ownerX.id && row?.companyId === opCoA.id, 'it lands on the owner, inside the operator\'s company');
    }
    {
      // Handing a property to another owner is a direct write, not a request
      // the owner must accept.
      const r = await patchJson(`/api/properties/${propX.id}`, opACookie, { ownerId: ownerLegacy.id });
      assert(r.status === 200, `operator reassigns its own property's owner (${r.status})`);
      const row = await prisma.property.findUnique({ where: { id: propX.id } });
      assert(row?.ownerId === ownerLegacy.id, 'the new owner took effect immediately');
    }

    // The owner's workspace was narrowed to «التقارير والماليات» on
    // 2026-08-20. Page access is client-side, so these assertions are what
    // actually prove the modules are gone: every revoked API answers 403, and
    // every API the surviving report pages still consume answers 200.
    console.log('\n--- I. Owner workspace = reports + financials + own data ---');
    for (const [path, label] of [
      ['/api/payments', 'payments'],
      ['/api/payments/status', 'payment provider status'],
      ['/api/messages', 'guest messages'],
      ['/api/messages/status', 'messaging status'],
      ['/api/products', 'marketplace products'],
      ['/api/calendar', 'operations calendar'],
      ['/api/whatsapp/status', 'WhatsApp device status'],
    ] as const) {
      const r = await getJson(path, ownerXCookie);
      assert(r.status === 403, `owner GET ${label} -> 403 (${r.status})`);
    }
    for (const [method, path, label] of [
      ['POST', '/api/properties', 'create a property'],
      ['PATCH', `/api/properties/${propH.id}`, 'edit a property'],
      ['POST', '/api/units', 'create a unit'],
      ['PATCH', `/api/units/${unitX.id}`, 'edit a unit'],
    ] as const) {
      const r = await call(method, path, ownerXCookie, { name: 'x' });
      assert(r.status === 403, `owner cannot ${label} (${r.status})`);
    }
    for (const [path, label] of [
      ['/api/dashboard', 'dashboard stats'],
      ['/api/bookings', 'own bookings (folded into the /reports statement)'],
      ['/api/properties', 'own properties'],
      ['/api/units', 'own units'],
      ['/api/transactions', 'own transactions'],
      ['/api/finance/party-accounts', 'own current account'],
      ['/api/owner-accounts', 'own payout rows'],
      ['/api/commission-rules', 'rules that target them'],
    ] as const) {
      const r = await getJson(path, ownerXCookie);
      assert(r.status === 200, `owner still reads ${label} (${r.status})`);
    }
    {
      // «اللي له واللي عليه» — the numbers the simplified home page shows.
      const r = await getJson('/api/finance/party-accounts', ownerXCookie);
      const t = r.body?.data?.totals;
      const parties = r.body?.data?.parties ?? [];
      assert(
        typeof t?.totalCredit === 'number' && typeof t?.totalDebit === 'number' && typeof t?.net === 'number',
        'party-accounts returns the له/عليه/الصافي totals the owner home renders',
      );
      assert(
        parties.every((p: { partyId: string }) => p.partyId === ownerX.id),
        `and only the owner's own row (${parties.length})`,
      );
    }
    {
      // «أنت تابع لشركة التشغيل: X» — modern link, via managedByCompanyId.
      const cookie = newOwner ? await mintCookie(newOwner.id) : null;
      const r = cookie ? await getJson('/api/dashboard', cookie) : null;
      const names = (r?.body?.data?.operatorCompanies ?? []).map((c: { name: string }) => c.name);
      assert(names.length === 1 && names[0] === 'RBAC Operator A', `operator-created owner is affiliated with its creator (got ${names.join(',')})`);
    }
    {
      // Legacy fallback: no managedByCompanyId, resolved from the companies
      // that operate their properties. ownerX now has one under each operator.
      const r = await getJson('/api/dashboard', ownerXCookie);
      const names = (r.body?.data?.operatorCompanies ?? []).map((c: { name: string }) => c.name).sort();
      assert(
        names.length === 2 && names[0] === 'RBAC Operator A' && names[1] === 'RBAC Operator B',
        `legacy owner resolves affiliation from their properties (got ${names.join(',')})`,
      );
    }
    {
      const r = await getJson('/api/dashboard', ownerBareCookie);
      const list = r.body?.data?.operatorCompanies;
      assert(Array.isArray(list) && list.length === 0, `an unlinked owner reports no operating company (got ${JSON.stringify(list)})`);
    }
    {
      const r = await getJson('/api/dashboard', opACookie);
      assert(r.body?.data?.operatorCompanies === undefined, 'the affiliation field is owner-only (absent for an operator)');
    }

    // «عاوز إن يكون لشركة التشغيل صلاحية تأكسس على الحسابات بتاعت الملاك
    // بحيث تتابع لو في مشكلة» — an operator may step into ITS OWN owners.
    console.log('\n--- J. Operator «دخول كحساب المالك» ---');
    {
      const r = await postJson('/api/auth/impersonate', opACookie, { userId: ownerX.id });
      assert(r.status === 200, `operator A enters its owner's account (${r.status})`);
      const imp = impersonationCookie(r.setCookie);
      assert(!!imp, 'an impersonation cookie was minted');
      if (imp) {
        const both = `${opACookie}; ${imp}`;
        {
          const p = await getJson('/api/properties', both);
          const ids = (p.body?.data ?? []).map((x: { id: string }) => x.id);
          assert(
            ids.includes(propH.id) && ids.includes(`${PREFIX}prop-i`) && !ids.includes(propY.id) && !ids.includes(propX.id),
            `subsequent requests resolve as the OWNER, not the operator (got ${ids.length} rows)`,
          );
        }
        {
          // The clincher: the operator's own privileges are gone while acting
          // as the owner — this is the owner's workspace, not a superset.
          const u = await getJson('/api/users', both);
          assert(u.status === 403, `the operator's own directory access is dropped while impersonating (${u.status})`);
        }
        {
          const d = await getJson('/api/dashboard', both);
          const names = (d.body?.data?.operatorCompanies ?? []).map((c: { name: string }) => c.name);
          assert(names.includes('RBAC Operator A'), 'the owner home resolves affiliation under impersonation too');
        }
        {
          // The other half of "acting as": endpoints the OWNER may read but
          // the operator may NOT must open up, or the owner's own pages 403
          // under impersonation. party-accounts is admin+owner — the operator
          // alone is refused it (asserted right after), so this pair proves
          // the proxy and the row scoping resolve the same identity.
          const pa = await getJson('/api/finance/party-accounts', both);
          const parties = pa.body?.data?.parties ?? [];
          assert(
            pa.status === 200 && parties.every((p: { partyId: string }) => p.partyId === ownerX.id),
            `owner-only endpoints open up while acting as them (${pa.status}, ${parties.length} rows)`,
          );
          const alone = await getJson('/api/finance/party-accounts', opACookie);
          assert(alone.status === 403, `and close again for the operator on its own (${alone.status})`);
        }
      }
      const back = await deleteJson('/api/auth/impersonate', opACookie);
      assert(back.status === 200, `«الرجوع لحسابي» clears the impersonation (${back.status})`);
      const after = await getJson('/api/properties', opACookie);
      const ids = (after.body?.data ?? []).map((x: { id: string }) => x.id);
      assert(ids.includes(propX.id) && !ids.includes(propY.id), 'and the operator is back to its own company view');
    }
    if (newOwner) {
      const r = await postJson('/api/auth/impersonate', opACookie, { userId: newOwner.id });
      assert(r.status === 200, `an owner linked by managedByCompanyId is reachable (${r.status})`);
      await deleteJson('/api/auth/impersonate', opACookie);
    }
    {
      // ownerLegacy was deactivated in section C — refused, deliberately:
      // getRequestScope ignores a cookie pointing at an inactive user, so
      // allowing it would show the operator its OWN data under the owner's
      // banner. Reactivating (an edit the operator is already allowed to make)
      // is the supported route.
      const off = await postJson('/api/auth/impersonate', opACookie, { userId: ownerLegacy.id });
      assert(off.status === 400 && off.body?.error === 'user_inactive', `a deactivated owner is refused (${off.status}, ${off.body?.error})`);
      await patchJson(`/api/users/${ownerLegacy.id}`, opACookie, { isActive: true });
      const on = await postJson('/api/auth/impersonate', opACookie, { userId: ownerLegacy.id });
      assert(on.status === 200, `once reactivated, the legacy staff-linked owner is reachable (${on.status})`);
      await deleteJson('/api/auth/impersonate', opACookie);
      await patchJson(`/api/users/${ownerLegacy.id}`, opACookie, { isActive: false });
    }
    for (const [userId, label] of [
      [ownerY.id, 'an owner of ANOTHER operating company'],
      [ownerBare.id, 'an owner it does not manage at all'],
      [opUserB.id, 'another operating company'],
      [adminUser.id, 'a platform admin'],
      [cleanSup.id, 'a cleaning supervisor'],
    ] as const) {
      const r = await postJson('/api/auth/impersonate', opACookie, { userId });
      assert(r.status === 403, `operator cannot enter ${label} (${r.status})`);
    }
    {
      const r = await postJson('/api/auth/impersonate', opACookie, { userId: opUserA.id });
      assert(r.status === 400 && r.body?.error === 'cannot_impersonate_self', `operator cannot impersonate itself (${r.status})`);
    }
    {
      const r = await postJson('/api/auth/impersonate', ownerXCookie, { userId: ownerY.id });
      assert(r.status === 403, `an owner cannot impersonate anyone — refused at the proxy (${r.status})`);
    }
    {
      const r = await postJson('/api/auth/impersonate', cleanSupCookie, { userId: ownerX.id });
      assert(r.status === 403, `a cleaning supervisor cannot impersonate anyone (${r.status})`);
    }
    {
      // Chaining stays impossible: authorization always reads the REAL
      // session, and the cookie holds a single target. An admin already
      // acting as an operator who then picks an owner lands on that owner
      // DIRECTLY via the admin rule — depth stays one, and it works even for
      // an owner that operator does not manage.
      const first = await postJson('/api/auth/impersonate', adminCookie, { userId: opUserA.id });
      assert(first.status === 200, `admin enters an operator (${first.status})`);
      const chained = await postJson('/api/auth/impersonate', `${adminCookie}; ${impersonationCookie(first.setCookie) ?? ''}`, { userId: ownerY.id });
      assert(chained.status === 200, `and can then enter ANY owner directly, by the admin rule (${chained.status})`);
      const imp = impersonationCookie(chained.setCookie);
      if (imp) {
        const p = await getJson('/api/properties', `${adminCookie}; ${imp}`);
        const ids = (p.body?.data ?? []).map((x: { id: string }) => x.id);
        assert(ids.includes(propY.id) && !ids.includes(propX.id), 'the cookie was replaced, not stacked — the request resolves as that owner');
      }
      await deleteJson('/api/auth/impersonate', adminCookie);
    }

    console.log(`\n==================================================`);
    console.log(`RESULT: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    console.log('\nCleaning up…');
    await cleanup();
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
