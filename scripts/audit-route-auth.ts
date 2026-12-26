/**
 * VIORA — API route authorisation auditor.
 *
 * Classifies every route handler by how it authenticates, and flags any
 * MUTATING route (POST/PUT/PATCH/DELETE) that reaches the database without
 * establishing a caller identity.
 *
 * WHY THIS EXISTS: /api/channels/sync had no session check at all, so one
 * unauthenticated POST could cancel every future booking on any unit. That was
 * invisible because auth is per-route (there is no middleware.ts) — nothing
 * makes an unprotected route look different from a protected one.
 *
 * Run: npx tsx scripts/audit-route-auth.ts       (no DB needed)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { API_PERMISSIONS, permissionKeyFor } from '../src/lib/api-permissions';

const ROOT = join(__dirname, '..');
const API = join(ROOT, 'src/app/api');

/**
 * Since src/proxy.ts enforces API_PERMISSIONS centrally for every /api/* request
 * BEFORE any handler runs, a route is covered if it resolves to a non-machine
 * table entry — the proxy establishes the caller identity even when the handler
 * itself carries no in-file auth signal. `machine` entries authenticate inside
 * the handler (HMAC/CRON_SECRET/public) and are treated as intentionally public.
 */
function proxyCoverage(route: string): 'enforced' | 'machine' | null {
  const key = permissionKeyFor(`/api/${route}`);
  if (!key) return null;
  return API_PERMISSIONS[key].machine ? 'machine' : 'enforced';
}

/** Routes that are deliberately public, with the reason they are safe. */
const INTENTIONALLY_PUBLIC: Record<string, string> = {
  'auth/request-otp': 'login entry point — must be reachable anonymously',
  'auth/verify-otp': 'login entry point — establishes the session',
  'auth/logout': 'clears own cookie only',
  'auth/me': 'reads own session; returns null when anonymous',
  'contact': 'public marketing contact form',
  'ical/[unitId]': 'public availability feed — OTAs fetch it unauthenticated',
  'channels/webhook/[platform]': 'machine caller; authenticated by HMAC signature',
  'channels/sync/all': 'machine caller; authenticated by CRON_SECRET',
  'channels/push/all': 'machine caller; authenticated by CRON_SECRET',
  'health': 'liveness probe',
  'payments/webhook': 'payment provider callback; verified by provider signature',
};

const AUTH_SIGNALS = [
  'getRequestScope', 'getSessionUser', 'assertUnitAccess', 'assertCronAuth',
  'requireAdmin', 'verifyAlmosaferSignature', 'readSession',
];

const DB_SIGNALS = ['prisma.', 'query<', 'query(', 'queryOne', 'db'];

interface Row {
  route: string;
  methods: string[];
  mutating: boolean;
  auth: string[];
  touchesDb: boolean;
  verdict: 'ok' | 'public-ok' | 'REVIEW';
  note: string;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (e === 'route.ts') out.push(p);
  }
  return out;
}

function main() {
  const rows: Row[] = [];

  for (const file of walk(API)) {
    const src = readFileSync(file, 'utf8');
    const route = relative(API, file).replace(/\\/g, '/').replace(/\/route\.ts$/, '');

    const methods = [...src.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)/g)]
      .map((m) => m[1]);
    const mutating = methods.some((m) => m !== 'GET');
    const auth = AUTH_SIGNALS.filter((s) => src.includes(s));
    const touchesDb = DB_SIGNALS.some((s) => src.includes(s));

    let verdict: Row['verdict'];
    let note = '';

    const proxy = proxyCoverage(route);

    if (auth.length > 0) {
      verdict = 'ok';
      note = auth.join(', ');
    } else if (proxy === 'enforced') {
      verdict = 'ok';
      note = 'enforced centrally by src/proxy.ts (API_PERMISSIONS)';
    } else if (proxy === 'machine' || INTENTIONALLY_PUBLIC[route]) {
      verdict = 'public-ok';
      note = INTENTIONALLY_PUBLIC[route] ?? 'machine caller; authenticates inside the handler';
    } else if (!touchesDb) {
      verdict = 'ok';
      note = 'no data access (static/config response)';
    } else {
      verdict = 'REVIEW';
      note = 'reaches data with no identity check and no proxy entry';
    }

    rows.push({ route, methods, mutating, auth, touchesDb, verdict, note });
  }

  rows.sort((a, b) => a.route.localeCompare(b.route));

  const review = rows.filter((r) => r.verdict === 'REVIEW');
  const pub = rows.filter((r) => r.verdict === 'public-ok');

  console.log(`${rows.length} route files\n`);
  console.log(`✅ ${rows.length - review.length - pub.length} authenticated`);
  console.log(`🌐 ${pub.length} intentionally public`);
  console.log(`${review.length === 0 ? '✅' : '❌'} ${review.length} need review\n`);

  if (pub.length) {
    console.log('--- intentionally public ---');
    for (const r of pub) {
      console.log(`  ${r.route.padEnd(34)} [${r.methods.join(',')}]  ${r.note}`);
    }
    console.log('');
  }

  if (review.length) {
    console.log('--- NEED REVIEW ---');
    for (const r of review) {
      const flag = r.mutating ? '🔴 MUTATING' : '🟡 read-only';
      console.log(`  ${flag}  ${r.route}  [${r.methods.join(',')}]`);
    }
    process.exit(1);
  }

  console.log('✅ every data-touching route establishes a caller identity.');
  process.exit(0);
}

main();
