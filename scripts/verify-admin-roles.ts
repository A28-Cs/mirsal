// VIORA — live verification for the admin-team RBAC matrix (Phase 1, 2026-08-24).
//
// What it proves against a RUNNING dev server + the local DB:
//   A. an admin-team member (adminRole set) is confined by the matrix at the
//      PROXY layer: allowed modules answer, denied modules 403 — including the
//      high-risk lines (settings Tech-only, finance Finance-only, users
//      edit-only-for-Tech);
//   B. the method→action mapping holds (view ≠ create ≠ delete on one module);
//   C. shared session infrastructure (notifications, auth/me, users read for
//      hydrate()) keeps working for every team role;
//   D. the root admin / CEO (adminRole = null) stays fully unrestricted;
//   E. only the CEO can mint admins or set adminRole (self-escalation guard).
// Self-cleaning: everything it creates is prefixed `arole-` and deleted in a
// `finally`, sessions included.
//
// Usage:  npx tsx --env-file=.env scripts/verify-admin-roles.ts
//         (VERIFY_BASE_URL overrides the default http://localhost:3000)

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'arole-';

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
    // ---- fixtures -------------------------------------------------------
    const mk = (adminRole: string | null, tag: string) =>
      prisma.user.create({
        data: {
          name: `${PREFIX}${tag}`,
          email: `${PREFIX}${tag}-${stamp}@example.com`,
          phone: '+966500000010',
          role: 'admin',
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          adminRole: adminRole as any,
          isActive: true,
        },
      });
    const ceo = await mk(null, 'ceo');
    const marketing = await mk('marketing', 'marketing');
    const finance = await mk('finance', 'finance');
    const techie = await mk('tech', 'tech');
    const ops = await mk('operations', 'ops');
    const supp = await mk('support', 'support');
    created.users.push(ceo.id, marketing.id, finance.id, techie.id, ops.id, supp.id);
    const cCeo = await mintCookie(ceo.id);
    const cMkt = await mintCookie(marketing.id);
    const cFin = await mintCookie(finance.id);
    const cTech = await mintCookie(techie.id);
    const cOps = await mintCookie(ops.id);
    const cSupp = await mintCookie(supp.id);

    // ---- A. matrix confinement at the proxy -----------------------------
    // ('landing-cms' itself is a page-only forward declaration with no API
    // route — site-content is the real CMS endpoint behind the module.)
    const mktCms = await call('POST', '/api/site-content', cMkt, {});
    check('A1 marketing write passes the proxy on the CMS module (F)', mktCms.status !== 403 && mktCms.status !== 401, mktCms);
    check('A2 marketing denied transactions (financial = No Access)', (await call('GET', '/api/transactions', cMkt)).status === 403);
    check('A3 marketing denied bookings (No Access)', (await call('GET', '/api/bookings', cMkt)).status === 403);
    check('A4 marketing denied platform settings', (await call('GET', '/api/admin/settings/email', cMkt)).status === 403);
    check('A5 finance reads transactions (Full on financial)', (await call('GET', '/api/transactions', cFin)).status < 400);
    check('A6 finance denied platform settings (Tech-only)', (await call('GET', '/api/admin/settings/payments', cFin)).status === 403);
    check('A7 finance denied tasks (operational)', (await call('GET', '/api/tasks', cFin)).status === 403);
    check('A8 tech reads platform settings (owner of the module)', (await call('GET', '/api/admin/settings/email', cTech)).status < 400);
    check('A9 tech denied transactions (finance isolation)', (await call('GET', '/api/transactions', cTech)).status === 403);
    check('A10 operations reads bookings', (await call('GET', '/api/bookings', cOps)).status < 400);
    check('A11 operations denied platform settings', (await call('GET', '/api/admin/settings/ttlock', cOps)).status === 403);

    // ---- B. method → action mapping on one module -----------------------
    // Operations has bookings VCE: GET ok, DELETE (not granted) 403 at proxy.
    const opsDel = await call('DELETE', `/api/bookings/${PREFIX}nonexistent`, cOps);
    check('B1 operations DELETE booking → 403 at the proxy (no delete in VCE)', opsDel.status === 403, opsDel);
    // Support has tasks VC: POST passes the proxy (handler may still 4xx on
    // payload — anything but 401/403 proves the layer under test).
    const suppPost = await call('POST', '/api/tasks', cSupp, {});
    check('B2 support POST task passes the proxy (create granted)', suppPost.status !== 403 && suppPost.status !== 401, suppPost);
    const suppDel = await call('DELETE', `/api/tasks/${PREFIX}nonexistent`, cSupp);
    check('B3 support DELETE task → 403 (no delete in VC)', suppDel.status === 403, suppDel);
    const suppEditBooking = await call('PATCH', `/api/bookings/${PREFIX}x`, cSupp, { notes: 'x' });
    check('B4 support PATCH booking → 403 (view-only, edits escalate to Ops)', suppEditBooking.status === 403, suppEditBooking);

    // ---- C. shared session infrastructure -------------------------------
    for (const [label, cookie] of [['marketing', cMkt], ['finance', cFin], ['support', cSupp]] as const) {
      check(`C1 ${label} keeps notifications`, (await call('GET', '/api/notifications', cookie)).status < 400);
      check(`C2 ${label} keeps auth/me`, (await call('GET', '/api/auth/me', cookie)).status < 400);
      check(`C3 ${label} keeps the hydrate() users read`, (await call('GET', '/api/users', cookie)).status < 400);
    }

    // ---- D. the CEO stays unrestricted ----------------------------------
    check('D1 CEO reads transactions', (await call('GET', '/api/transactions', cCeo)).status < 400);
    check('D2 CEO reads platform settings', (await call('GET', '/api/admin/settings/email', cCeo)).status < 400);
    check('D3 CEO reads bookings', (await call('GET', '/api/bookings', cCeo)).status < 400);

    // ---- E. admin minting / adminRole is CEO-only -----------------------
    // Tech has users VE → PATCH passes the proxy, but the HANDLER must refuse
    // both admin-target edits and adminRole changes (canManageAdminUsers).
    const techPromote = await call('PATCH', `/api/users/${marketing.id}`, cTech, { adminRole: null });
    check('E1 tech cannot clear another admin\'s adminRole (handler guard)', techPromote.status === 403, techPromote);
    const techEditAdmin = await call('PATCH', `/api/users/${ceo.id}`, cTech, { name: 'x' });
    check('E2 tech cannot edit an admin account at all', techEditAdmin.status === 403, techEditAdmin);
    const mktCreateAdmin = await call('POST', '/api/users', cMkt, {
      name: `${PREFIX}evil`, email: `${PREFIX}evil-${stamp}@example.com`, role: 'admin',
    });
    check('E3 a team member cannot mint an admin (403 role_not_allowed)', mktCreateAdmin.status === 403, mktCreateAdmin);
    const ceoCreate = await call('POST', '/api/users', cCeo, {
      name: `${PREFIX}newpm`, email: `${PREFIX}newpm-${stamp}@example.com`, phone: '0500000011',
      role: 'admin', adminRole: 'product',
    });
    const newAdmin = ceoCreate.body?.data ?? ceoCreate.body;
    if (newAdmin?.id) created.users.push(newAdmin.id);
    check('E4 CEO creates an admin WITH a team role', ceoCreate.status === 201 && newAdmin?.adminRole === 'product', ceoCreate);
    const ceoAssign = await call('PATCH', `/api/users/${marketing.id}`, cCeo, { adminRole: 'design' });
    const reassigned = ceoAssign.body?.data ?? ceoAssign.body;
    check('E5 CEO reassigns a team role via PATCH', ceoAssign.status < 400 && reassigned?.adminRole === 'design', ceoAssign);
  } finally {
    await prisma.session.deleteMany({ where: { token: { startsWith: PREFIX } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    await prisma.$disconnect();
  }

  console.log(`\n${failed === 0 ? '🎉' : '⚠️'} ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
