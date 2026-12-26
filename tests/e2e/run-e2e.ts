/**
 * VIORA — End-to-end HTTP scenario suite.
 *
 * Exercises every feature's HTTP surface against a RUNNING server
 * (default http://localhost:3000). Logs in via the OTP dev flow
 * (request-otp -> devCode '1234' -> verify-otp) as the admin user,
 * captures the viora_session cookie, then walks the read + admin
 * settings endpoints for all modules.
 *
 * Usage:  BASE_URL=http://localhost:3000 npx tsx tests/e2e/run-e2e.ts
 * Exits non-zero if any scenario fails.
 */

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@viora.sa';
const DEV_CODE = process.env.OTP_DEV_CODE ?? '1234';

let cookie = '';
let pass = 0;
let fail = 0;
const failures: string[] = [];

function log(ok: boolean, name: string, detail = '') {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    failures.push(name + (detail ? ` — ${detail}` : ''));
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function req(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; json: Record<string, unknown>; setCookie: string | null }> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (cookie) headers['cookie'] = cookie;
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
}

/** GET endpoint that must return 200 and (optionally) ok:true. */
async function expectOk(name: string, path: string) {
  const { status, json } = await req(path);
  log(status === 200 && (json?.ok !== false), name, `HTTP ${status}`);
}

async function main() {
  console.log(`\nVIORA E2E — target ${BASE}\n`);

  // ---- Auth (OTP dev flow) ----
  console.log('Auth');
  const otpReq = await req('/api/auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL }),
  });
  log(otpReq.status === 200, 'request-otp', `HTTP ${otpReq.status}`);
  const code = otpReq.json?.devCode ?? DEV_CODE;

  const verify = await req('/api/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, code }),
  });
  log(verify.status === 200 && verify.json?.ok !== false, 'verify-otp', `HTTP ${verify.status}`);
  if (verify.setCookie) {
    // keep just the viora_session pair
    const m = verify.setCookie.match(/viora_session=[^;]+/);
    if (m) cookie = m[0];
  }
  log(!!cookie, 'session cookie captured');

  // ---- Core read surfaces (Phase 1) ----
  console.log('\nCore modules (read)');
  await expectOk('users', '/api/users');
  await expectOk('units', '/api/units');
  await expectOk('properties', '/api/properties');
  await expectOk('bookings', '/api/bookings');
  await expectOk('tasks', '/api/tasks');
  await expectOk('transactions', '/api/transactions');
  await expectOk('dashboard', '/api/dashboard');
  await expectOk('access-codes', '/api/access-codes');

  // ---- Smart locks (Phase 2c) ----
  console.log('\nSmart locks');
  await expectOk('locks', '/api/locks');
  await expectOk('locks status', '/api/locks/status');

  // ---- Admin settings resolver endpoints (Phase 2a/2b/2c) ----
  console.log('\nAdmin settings (channex / whatsapp / ttlock)');
  await expectOk('settings/channex GET', '/api/admin/settings/channex');
  await expectOk('settings/whatsapp GET', '/api/admin/settings/whatsapp');
  await expectOk('settings/ttlock GET', '/api/admin/settings/ttlock');

  // ---- Auth enforcement: an unauthenticated request must be rejected ----
  console.log('\nAuth enforcement');
  const saved = cookie;
  cookie = '';
  const unauth = await req('/api/admin/settings/ttlock');
  log(unauth.status === 401 || unauth.status === 403, 'ttlock requires auth', `HTTP ${unauth.status}`);
  cookie = saved;

  // ---- Summary ----
  console.log(`\n${'='.repeat(48)}`);
  console.log(`E2E result: ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log('Failures:');
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log('All E2E scenarios passed.');
}

main().catch((err) => {
  console.error('E2E runner crashed:', err);
  process.exit(1);
});
