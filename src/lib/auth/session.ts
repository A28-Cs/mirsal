import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { authSecret } from '@/lib/auth/secret';

/**
 * Session management.
 *
 * On successful OTP verification we create a Session row and set a signed,
 * HttpOnly cookie containing the session token. The cookie value is
 * `<token>.<hmac>` so a tampered token is rejected before we even hit the DB.
 */

export const SESSION_COOKIE = 'viora_session';
const SESSION_TTL_DAYS = 30;

// An admin "acting as" another user (the دخول/"Login As" button on /users)
// stores the target's userId here instead of swapping SESSION_COOKIE — the
// admin's own real session stays intact underneath so they can always
// return to it. getRequestScope() resolves the effective identity from
// this cookie (only when the real session is an admin), so every read AND
// write during impersonation is genuinely scoped/attributed to the target
// user, not silently executed as the admin. See lib/auth/scope.ts.
export const IMPERSONATE_COOKIE = 'viora_impersonate';
const IMPERSONATE_TTL_SECONDS = 12 * 60 * 60; // 12h — an abandoned tab shouldn't stay "as" someone forever

function sign(token: string): string {
  return createHmac('sha256', authSecret()).update(token).digest('hex');
}

/** Build the cookie value: random token + HMAC signature. */
function pack(token: string): string {
  return `${token}.${sign(token)}`;
}

/** Validate the HMAC and return the raw token, or null if tampered. */
function unpack(value: string): string | null {
  const idx = value.lastIndexOf('.');
  if (idx <= 0) return null;
  const token = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  const expected = sign(token);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? token : null;
}

/** Create a DB session for a user and set the signed cookie. */
export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);

  await prisma.session.create({ data: { token, userId, expiresAt } });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, pack(token), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
  // A fresh real login must never inherit a stale impersonation cookie left
  // over from a previous session on the same browser (shared machine, or an
  // admin who logged out mid-impersonation) — that would silently start the
  // new session "acting as" whoever the old cookie pointed at.
  jar.delete(IMPERSONATE_COOKIE);
}

/** Set the impersonation cookie (see IMPERSONATE_COOKIE doc above). Callers
 * must verify the REAL session is an admin before calling this — it does
 * not check authorization itself. */
export async function setImpersonation(userId: string): Promise<void> {
  const jar = await cookies();
  jar.set(IMPERSONATE_COOKIE, pack(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: IMPERSONATE_TTL_SECONDS,
  });
}

/** Clear the impersonation cookie, returning subsequent requests to the real session. */
export async function clearImpersonation(): Promise<void> {
  const jar = await cookies();
  jar.delete(IMPERSONATE_COOKIE);
}

/** Read + verify the impersonation cookie. Returns the target userId, or
 * null if absent/tampered — does NOT check the target still exists/is
 * active (callers, i.e. getRequestScope, must do that). */
export async function getImpersonatedUserId(): Promise<string | null> {
  const jar = await cookies();
  return verifyImpersonationCookie(jar.get(IMPERSONATE_COOKIE)?.value);
}

/**
 * Same check against a raw cookie value, for the API proxy — which reads
 * cookies straight off the incoming request rather than from the jar. Mirrors
 * `resolveSessionUser` vs `getSessionUser` above.
 */
export function verifyImpersonationCookie(raw: string | undefined | null): string | null {
  if (!raw) return null;
  return unpack(raw);
}

/**
 * Resolve a user from a raw session-cookie value (`<token>.<hmac>`), or null.
 * Shared by `getSessionUser()` (cookie jar) and the API proxy, which reads the
 * cookie straight off the incoming request.
 */
export async function resolveSessionUser(raw: string | undefined | null) {
  if (!raw) return null;

  const token = unpack(raw);
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  if (!session.user.isActive) return null;

  return session.user;
}

/** Resolve the currently logged-in user from the session cookie (or null). */
export async function getSessionUser() {
  const jar = await cookies();
  return resolveSessionUser(jar.get(SESSION_COOKIE)?.value);
}

/** Destroy the current session (DB row + cookie). */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (raw) {
    const token = unpack(raw);
    if (token) {
      await prisma.session.deleteMany({ where: { token } });
    }
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(IMPERSONATE_COOKIE);
}
