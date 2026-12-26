// VIORA — live verification for the DB-backed RBAC matrix editor (Phase 2, 2026-08-24).
//
// What it proves against a RUNNING dev server + the local DB:
//   A. GET /api/admin/role-permissions is root-admin-only (team members and
//      non-admins 403, unauthenticated 401) and returns the seeded matrix.
//   B. PUT .../role-permissions/:role/:module edits a cell and it takes
//      effect on the VERY NEXT request — no restart, no redeploy — proving
//      the proxy's isAllowed() call is reading the live DB-backed cache
//      (src/lib/auth/role-matrix-store.ts), not a build-time constant.
//   C. Validation: unknown role/module, invalid actions, write-without-view
//      are all rejected before anything is written.
//   D. POST /api/auth/verify-otp (simulated via a minted session + GET
//      /api/auth/me, its client-side equivalent) returns adminRole AND a
//      moduleAccess snapshot that matches the live matrix for that role —
//      the fix for the Phase-1 propagation gap this phase's audit uncovered.
//   E. The edit from B is reverted so the seed data is left exactly as it
//      shipped in the migration.
// Self-cleaning: everything it creates is prefixed `rpedit-` and deleted in a
// `finally`, sessions included.
//
// Usage:  npx tsx --env-file=.env scripts/verify-role-permission-editing.ts
//         (VERIFY_BASE_URL overrides the default http://localhost:3000)

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'rpedit-';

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
  const created: { users: string[] } = { users: [] };
  try {
    const ceo = await prisma.user.create({
      data: { name: `${PREFIX}ceo`, email: `${PREFIX}ceo-${stamp}@example.com`, phone: '+966500000020', role: 'admin', adminRole: null, isActive: true },
    });
    const marketing = await prisma.user.create({
      data: { name: `${PREFIX}marketing`, email: `${PREFIX}marketing-${stamp}@example.com`, phone: '+966500000021', role: 'admin', adminRole: 'marketing', isActive: true },
    });
    created.users.push(ceo.id, marketing.id);
    const cCeo = await mintCookie(ceo.id);
    const cMkt = await mintCookie(marketing.id);

    // ---- A. GET is root-admin-only ---------------------------------------
    const getAsCeo = await call('GET', '/api/admin/role-permissions', cCeo);
    check('A1 CEO reads the full matrix', getAsCeo.status === 200 && Array.isArray(getAsCeo.body?.data?.roles), getAsCeo);
    check('A2 team member 403s on GET', (await call('GET', '/api/admin/role-permissions', cMkt)).status === 403);
    check('A3 unauthenticated 401s on GET', (await call('GET', '/api/admin/role-permissions', null)).status === 401);

    const before = getAsCeo.body.data.matrix.marketing.financial as string[];
    check('A4 seed data matches the known Phase-1 default (marketing has NO financial access)', before.length === 0, before);

    // ---- B. an edit takes effect on the VERY NEXT request ----------------
    check('B1 BEFORE the edit: marketing is denied transactions', (await call('GET', '/api/transactions', cMkt)).status === 403);

    const put = await call('PUT', '/api/admin/role-permissions/marketing/financial', cCeo, { actions: ['view'] });
    check('B2 CEO PUTs a new grant (marketing: financial -> view)', put.status === 200 && JSON.stringify(put.body.data.actions) === JSON.stringify(['view']), put);

    // No restart, no delay — same running process.
    check('B3 AFTER the edit: marketing reads transactions immediately', (await call('GET', '/api/transactions', cMkt)).status < 400);
    check('B4 AFTER the edit: marketing still cannot WRITE transactions (view only)', (await call('POST', '/api/transactions', cMkt, {})).status === 403);

    // ---- C. validation ------------------------------------------------------
    const badRole = await call('PUT', '/api/admin/role-permissions/ceo-shadow/financial', cCeo, { actions: ['view'] });
    check('C1 unknown role rejected', badRole.status === 400 && badRole.body.error === 'unknown_role', badRole);
    const badModule = await call('PUT', '/api/admin/role-permissions/marketing/not-a-module', cCeo, { actions: ['view'] });
    check('C2 unknown module rejected', badModule.status === 400 && badModule.body.error === 'unknown_module', badModule);
    const badAction = await call('PUT', '/api/admin/role-permissions/marketing/financial', cCeo, { actions: ['view', 'approve'] });
    check('C3 invalid action string rejected', badAction.status === 400 && badAction.body.error === 'invalid_actions', badAction);
    const writeNoView = await call('PUT', '/api/admin/role-permissions/marketing/financial', cCeo, { actions: ['edit'] });
    check('C4 write-without-view rejected', writeNoView.status === 400 && writeNoView.body.error === 'write_without_view', writeNoView);
    const teamPut = await call('PUT', '/api/admin/role-permissions/tech/settings', cMkt, { actions: [] });
    check('C5 a team member cannot PUT at all (403, defense in depth)', teamPut.status === 403, teamPut);

    // ---- D. session payload carries adminRole + a live moduleAccess snapshot
    const me = await call('GET', '/api/auth/me', cMkt);
    check('D1 GET /api/auth/me returns adminRole (the Phase-1 propagation gap this phase closed)', me.body?.user?.adminRole === 'marketing', me.body);
    check('D2 moduleAccess reflects the edit just made (financial -> view)', JSON.stringify(me.body?.user?.moduleAccess?.financial) === JSON.stringify(['view']), me.body?.user?.moduleAccess);
    check('D3 moduleAccess for an untouched module still matches the static default (marketing has NO channels access)', JSON.stringify(me.body?.user?.moduleAccess?.channels) === JSON.stringify([]), me.body?.user?.moduleAccess);
    const meCeo = await call('GET', '/api/auth/me', cCeo);
    check('D4 the CEO carries NO moduleAccess (root admin bypasses the matrix entirely)', meCeo.body?.user?.moduleAccess === undefined, meCeo.body);

    // ---- E. revert ----------------------------------------------------------
    const revert = await call('PUT', '/api/admin/role-permissions/marketing/financial', cCeo, { actions: [] });
    check('E1 reverted marketing/financial back to No Access', revert.status === 200 && revert.body.data.actions.length === 0, revert);
    check('E2 marketing denied transactions again after revert', (await call('GET', '/api/transactions', cMkt)).status === 403);
  } finally {
    await prisma.session.deleteMany({ where: { token: { startsWith: PREFIX } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    // Belt-and-suspenders: make ABSOLUTELY sure the seed row is back to its
    // shipped value even if an assertion above failed mid-script.
    await prisma.rolePermission.updateMany({ where: { role: 'marketing', module: 'financial' }, data: { actions: [] } });
    await prisma.$disconnect();
  }

  console.log(`\n${failed === 0 ? '🎉' : '⚠️'} ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
