// VIORA — central API authorisation (Next 16 Proxy, formerly "middleware").
//
// WHY THIS EXISTS: auth was enforced per-route by hand, so routes silently
// drifted from the API_PERMISSIONS contract — e.g. PATCH /api/users/:id had no
// check at all and would promote any caller to admin. This proxy makes the
// declarative table in lib/api-permissions.ts the single enforcement point for
// every /api/* request: no route can be reached without first satisfying its
// role entry. Individual handlers still run getRequestScope() for row-level
// tenant isolation — this layer only decides "may this ROLE touch this
// resource type at all?" (defense in depth, not a replacement).
//
// Runtime: Next 16 Proxy defaults to the Node.js runtime, so Prisma works here.

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { API_PERMISSIONS, permissionKeyFor, isAllowed, isPublicFor } from '@/lib/api-permissions';
import {
  resolveSessionUser,
  verifyImpersonationCookie,
  SESSION_COOKIE,
  IMPERSONATE_COOKIE,
} from '@/lib/auth/session';
import { resolveEffectiveUser } from '@/lib/auth/impersonation';
// Side-effect only: starts the DB-backed admin-role matrix cache (Phase 2) —
// eager load + periodic refresh so isAllowed()'s adminRoleCanApi() call below
// reads live RolePermission data instead of the static build-time default.
import '@/lib/auth/role-matrix-store';

function deny(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const method = req.method;

  // CORS preflight — never carries credentials; let Next handle it.
  if (method === 'OPTIONS') return NextResponse.next();

  const key = permissionKeyFor(pathname);
  // Fail closed: an /api route with no permission entry is not reachable. Every
  // real route is mapped in API_PERMISSIONS; an unmapped path is a mistake, not
  // a public endpoint.
  if (!key) return deny('no_permission_entry', 403);

  const perm = API_PERMISSIONS[key];

  // Machine callers (public login, HMAC-signed webhooks, CRON_SECRET jobs) and
  // per-method public entries (publicRead/publicWrite) authenticate themselves
  // inside the handler — no session is resolved and the role lists don't apply
  // for this method.
  if (isPublicFor(perm, method)) return NextResponse.next();

  const user = await resolveSessionUser(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return deny('unauthorized', 401);

  // While "acting as" someone (see lib/auth/impersonation.ts), a request is
  // authorized as THAT user — the same identity lib/auth/scope.ts will scope
  // its rows to. Judging the raw session here instead would let the two layers
  // disagree: an operator inside «دخول كحساب المالك» would be refused the
  // owner-only endpoints the owner's own pages are built from, while still
  // carrying its own operator powers into handlers running with owner scope.
  //
  // 'auth/impersonate' is the one exception, judged by the REAL session — its
  // handler authorizes that way too, and DELETE is the only way back out, so
  // it must never depend on the identity currently being impersonated.
  const actor =
    key === 'auth/impersonate'
      ? user
      : await resolveEffectiveUser(
          user,
          verifyImpersonationCookie(req.cookies.get(IMPERSONATE_COOKIE)?.value),
        );

  if (!isAllowed(perm, actor.role, method, { key, adminRole: actor.adminRole ?? null })) return deny('forbidden', 403);

  return NextResponse.next();
}

export const config = {
  matcher: ['/api/:path*'],
};
