// VIORA — live verification for the operator "العمال" (workers) model and the
// removal of the block-partner feature (2026-08-21).
//
// What it proves against a RUNNING dev server + the local DB:
//   A. an operator can add a staff account with NO role choice server-side
//      semantics: POST /api/users { role:'operator' } from an operator session
//      creates a user in the SAME company (no new Company row);
//   B. that worker shows up in GET /api/users for the operator, while another
//      company's operator and the admin never do;
//   C. the operator can PATCH (contact fields + isActive) and DELETE its own
//      worker, but never its own row, never a foreign operator, and never a
//      privilege-bearing field (role/companyId);
//   D. the block feature is gone: /api/companies/[id]/blocked-partners is no
//      longer a route, list routes ignore ?view=blocked, and no user carries
//      `blockedByMe`.
// Self-cleaning: everything it creates is prefixed `opwk-` and deleted in a
// `finally`, sessions included.
//
// Usage:  npx tsx --env-file=.env scripts/verify-operator-workers.ts
//         (VERIFY_BASE_URL overrides the default http://localhost:3000)

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'opwk-';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || extra === undefined ? '' : ` — ${JSON.stringify(extra)}`}`);
}

function sign(token: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET not set');
  return createHmac('sha256', secret).update(token).digest('hex');
}
async function mintCookie(userId: string): Promise<string> {
  const token = `${PREFIX}${randomBytes(16).toString('hex')}`;
  await prisma.session.create({ data: { token, userId, expiresAt: new Date(Date.now() + 3600_000) } });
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
  return { status: res.status, body };
}

async function main() {
  const stamp = Date.now();
  const created: { users: string[]; companies: string[] } = { users: [], companies: [] };
  try {
    // ---- fixtures -------------------------------------------------------
    const coA = await prisma.company.create({
      data: { name: `${PREFIX}Op A ${stamp}`, type: 'operator', status: 'active', contactName: 'A', contactEmail: `${PREFIX}a-${stamp}@example.com`, contactPhone: '+966500000001' },
    });
    const coB = await prisma.company.create({
      data: { name: `${PREFIX}Op B ${stamp}`, type: 'operator', status: 'active', contactName: 'B', contactEmail: `${PREFIX}b-${stamp}@example.com`, contactPhone: '+966500000002' },
    });
    created.companies.push(coA.id, coB.id);
    const opA = await prisma.user.create({ data: { name: `${PREFIX}opA`, email: `${PREFIX}opa-${stamp}@example.com`, phone: '+966500000003', role: 'operator', companyId: coA.id, isActive: true } });
    const opB = await prisma.user.create({ data: { name: `${PREFIX}opB`, email: `${PREFIX}opb-${stamp}@example.com`, phone: '+966500000004', role: 'operator', companyId: coB.id, isActive: true } });
    created.users.push(opA.id, opB.id);
    const cookieA = await mintCookie(opA.id);
    const cookieB = await mintCookie(opB.id);

    // ---- A. add a worker ------------------------------------------------
    const companiesBefore = await prisma.company.count();
    const add = await call('POST', '/api/users', cookieA, {
      name: `${PREFIX}worker`, email: `${PREFIX}worker-${stamp}@example.com`, phone: '0500000005', role: 'operator',
      companyName: 'SHOULD BE IGNORED', companyId: coB.id,
    });
    const worker = add.body?.data ?? add.body;
    if (worker?.id) created.users.push(worker.id);
    check('A1 operator POST role=operator → 201', add.status === 201, add);
    check('A2 worker lands in the operator\'s OWN company (body companyId/companyName ignored)', worker?.companyId === coA.id, worker);
    check('A3 no new Company row was created', (await prisma.company.count()) === companiesBefore);
    check('A4 worker carries role operator', worker?.role === 'operator');

    const addNoCo = await call('POST', '/api/users', cookieA, { name: 'x', email: `${PREFIX}x-${stamp}@example.com`, role: 'admin' });
    check('A5 operator still cannot create an admin (403)', addNoCo.status === 403, addNoCo);

    // ---- B. visibility ---------------------------------------------------
    const listA = await call('GET', '/api/users', cookieA);
    const rowsA: Array<{ id: string; role: string; blockedByMe?: unknown }> = listA.body?.data ?? listA.body ?? [];
    const idsA = new Set(rowsA.map((u) => u.id));
    check('B1 operator A sees itself + its worker', idsA.has(opA.id) && idsA.has(worker?.id));
    check('B2 operator A does NOT see operator B', !idsA.has(opB.id));
    check('B3 operator A sees no admin', !rowsA.some((u) => u.role === 'admin'));
    check('B4 no `blockedByMe` on any user row', !rowsA.some((u) => 'blockedByMe' in u));
    const listB = await call('GET', '/api/users', cookieB);
    const idsB = new Set((listB.body?.data ?? listB.body ?? []).map((u: { id: string }) => u.id));
    check('B5 operator B does NOT see A\'s worker', !idsB.has(worker?.id));

    // ---- C. edit / deactivate / delete ----------------------------------
    const patchOk = await call('PATCH', `/api/users/${worker.id}`, cookieA, { name: `${PREFIX}worker renamed`, isActive: false });
    check('C1 operator PATCH own worker (name + isActive) → 200', patchOk.status === 200, patchOk);
    const after = await prisma.user.findUnique({ where: { id: worker.id } });
    check('C2 …and it persisted', after?.name === `${PREFIX}worker renamed` && after?.isActive === false);
    const patchRole = await call('PATCH', `/api/users/${worker.id}`, cookieA, { role: 'admin' });
    check('C3 operator PATCH role on own worker → 403', patchRole.status === 403, patchRole);
    const patchCo = await call('PATCH', `/api/users/${worker.id}`, cookieA, { companyId: coB.id });
    check('C4 operator PATCH companyId on own worker → 403', patchCo.status === 403, patchCo);
    const patchSelf = await call('PATCH', `/api/users/${opA.id}`, cookieA, { isActive: false });
    check('C5 operator PATCH its own row → 403', patchSelf.status === 403, patchSelf);
    const patchForeign = await call('PATCH', `/api/users/${worker.id}`, cookieB, { name: 'hijack' });
    check('C6 operator B PATCH A\'s worker → 403', patchForeign.status === 403, patchForeign);
    const delForeign = await call('DELETE', `/api/users/${worker.id}`, cookieB);
    check('C7 operator B DELETE A\'s worker → 403', delForeign.status === 403, delForeign);
    const delSelf = await call('DELETE', `/api/users/${opA.id}`, cookieA);
    check('C8 operator DELETE its own row → 403', delSelf.status === 403, delSelf);
    const delOk = await call('DELETE', `/api/users/${worker.id}`, cookieA);
    check('C9 operator DELETE own worker → 200', delOk.status === 200, delOk);
    check('C10 …and the row is gone', (await prisma.user.findUnique({ where: { id: worker.id } })) === null);

    // ---- D. block feature is gone ---------------------------------------
    const blockRoute = await call('POST', `/api/companies/${coA.id}/blocked-partners`, cookieA, { blockedUserId: opB.id });
    check('D1 /blocked-partners route no longer exists (403 no_permission_entry or 404)', blockRoute.status === 403 || blockRoute.status === 404, blockRoute);
    const live = await call('GET', '/api/properties', cookieA);
    const archive = await call('GET', '/api/properties?view=blocked', cookieA);
    check('D2 ?view=blocked is ignored (same result as live)', live.status === 200 && archive.status === 200 && JSON.stringify(live.body) === JSON.stringify(archive.body), { live: live.status, archive: archive.status });
    const tables = await prisma.$queryRaw<Array<{ table_name: string }>>`SELECT table_name FROM information_schema.tables WHERE table_name = 'blocked_partners'`;
    check('D3 blocked_partners table dropped', tables.length === 0);
  } finally {
    await prisma.session.deleteMany({ where: { token: { startsWith: PREFIX } } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: created.users } }, { email: { startsWith: PREFIX } }] } });
    await prisma.company.deleteMany({ where: { id: { in: created.companies } } });
    await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
