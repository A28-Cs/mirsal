// VIORA — one-off admin session minting (bootstrap only)
//
// Mirrors src/lib/auth/session.ts's createSession() exactly, but runs from
// the CLI instead of inside a request — for the one situation the normal
// login flow can't reach: an admin needs to configure the outbound email
// provider (Settings → Email) but can't log in BECAUSE email isn't
// configured yet. Mint a session here, paste the cookie, fix Settings, then
// delete the session — real OTP login takes over from there.
//
// Usage:
//   npx tsx --env-file=.env scripts/mint-session.ts admin@example.com
//
// Cleanup (run once real OTP login is confirmed working):
//   npx tsx --env-file=.env scripts/mint-session.ts --cleanup

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Greppable prefix so the cleanup deleteMany() below (or a manual query)
// only ever touches sessions minted by this script, never real logins.
const TOKEN_PREFIX = 'bootstrap-';
const SESSION_TTL_DAYS = 30;

function authSecret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value) {
    throw new Error(
      'AUTH_SECRET is not set in this environment — cannot sign a session cookie. ' +
        'Set it the same way the running app does before using this script.',
    );
  }
  return value;
}

function sign(token: string): string {
  return createHmac('sha256', authSecret()).update(token).digest('hex');
}

async function mint(email: string) {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) throw new Error(`No user found with email ${email}`);
  if (!user.isActive) throw new Error(`User ${email} is isActive=false — activate it first`);

  const token = `${TOKEN_PREFIX}${randomBytes(32).toString('hex')}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  await prisma.session.create({ data: { token, userId: user.id, expiresAt } });

  const cookieValue = `${token}.${sign(token)}`;

  console.log(`\n✅ Session minted for ${user.email} (role=${user.role}), expires ${expiresAt.toISOString()}\n`);
  console.log('Cookie name:  viora_session');
  console.log('Cookie value:');
  console.log(cookieValue);
  console.log(
    '\nPaste this as a cookie for the site\'s domain (DevTools → Application → Cookies — ' +
      'the cookie is HttpOnly so it cannot be set from a page\'s own JS console).',
  );
  console.log(
    '\nThe dashboard layout also reads localStorage[\'viora-store\'] to know who is logged in. ' +
      'After setting the cookie, run this in the browser console on the site:',
  );
  console.log(
    `\nfetch('/api/auth/me').then(r=>r.json()).then(d=>{localStorage.setItem('viora-store',` +
      `JSON.stringify({state:{currentUser:d.user??d.data?.user},version:0}));location.href='/settings'})\n`,
  );
  console.log(
    `⚠️  Delete this session once real OTP login works: npx tsx --env-file=.env scripts/mint-session.ts --cleanup\n`,
  );
}

async function cleanup() {
  const { count } = await prisma.session.deleteMany({
    where: { token: { startsWith: TOKEN_PREFIX } },
  });
  console.log(`🧹 Deleted ${count} bootstrap session(s).`);
}

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: mint-session.ts <email> | mint-session.ts --cleanup');
    process.exit(1);
  }
  if (arg === '--cleanup') {
    await cleanup();
    return;
  }
  await mint(arg);
}

main()
  .catch((err) => {
    console.error('❌', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
