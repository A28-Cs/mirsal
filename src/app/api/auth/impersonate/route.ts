import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, setImpersonation, clearImpersonation } from '@/lib/auth/session';
import { ownerBelongsToCompany } from '@/lib/auth/owner-membership';
import { mapUser, withModuleAccess } from '@/lib/data/mappers';
import type { UserRole } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/impersonate  { userId }
 *
 * "Login As" — sets a signed impersonation cookie so subsequent requests
 * resolve their scope as `userId` instead of the real session (see
 * getRequestScope in lib/auth/scope.ts) — without swapping the caller's own
 * viora_session, so they can always return to it via DELETE below.
 *
 * Two callers, two rules:
 *   • admin    — any active user (the «دخول» button on /users).
 *   • operator — ONLY an owner its own company manages («دخول كحساب المالك»
 *                on /company-owners, 2026-08-20): the operating company owns
 *                the owner's account end to end, so it needs to see what the
 *                owner sees when they report a problem.
 *
 * getSessionUser() (not getRequestScope()) is used deliberately here: this
 * must check the REAL underlying session, not whatever the request currently
 * resolves to. That is also what keeps impersonation one level deep — the
 * cookie holds a single target and the real session never changes, so an
 * admin who is already "acting as" an operator and then picks one of that
 * company's owners simply lands on the owner DIRECTLY, via the admin rule,
 * with the banner still naming the admin as the real account.
 */

interface RealSession {
  id: string;
  role: UserRole;
}

interface ImpersonationTarget {
  id: string;
  role: UserRole;
  isActive: boolean;
}

/**
 * The whole authorization decision, as a pure function — exported so the
 * matrix can be unit-tested without a database or a session.
 *
 * Returns null when the impersonation is allowed, or the {status, error} to
 * respond with. `targetBelongsToRealCompany` is only consulted for operator
 * callers; compute it with ownerBelongsToCompany().
 */
export function impersonationDenial(
  real: RealSession,
  target: ImpersonationTarget,
  ctx: { targetBelongsToRealCompany: boolean },
): { status: 400 | 403; error: string } | null {
  if (real.role !== 'admin' && real.role !== 'operator') {
    return { status: 403, error: 'forbidden' };
  }
  if (target.id === real.id) {
    return { status: 400, error: 'cannot_impersonate_self' };
  }
  if (real.role === 'operator') {
    // An operator may only ever step into one of ITS OWN owners. Anything
    // else — a foreign owner, another operator, an admin, its own crew — is
    // rejected outright rather than silently scoped down, so a wrong id can't
    // be used to probe which accounts exist (same posture as the owner-detail
    // route's belongs-check).
    if (target.role !== 'owner') return { status: 403, error: 'forbidden' };
    if (!ctx.targetBelongsToRealCompany) return { status: 403, error: 'forbidden' };
  }
  // Deactivated accounts are refused for BOTH callers, because getRequestScope
  // ignores an impersonation cookie pointing at an inactive user: the caller
  // would keep seeing their own data under someone else's banner, which is
  // worse than a clear error. To troubleshoot a suspended owner, an operator
  // reactivates it first (PATCH /api/users/[id] isActive), then impersonates.
  if (!target.isActive) return { status: 400, error: 'user_inactive' };
  return null;
}

export async function POST(req: Request) {
  const real = await getSessionUser();
  if (!real) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  const body = await req.json().catch(() => null);
  const userId = typeof body?.userId === 'string' ? body.userId : null;
  if (!userId) return NextResponse.json({ ok: false, error: 'missing_user_id' }, { status: 400 });

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });

  const targetBelongsToRealCompany =
    real.role === 'operator' && real.companyId
      ? await ownerBelongsToCompany(target, real.companyId)
      : false;

  const denial = impersonationDenial(real, target, { targetBelongsToRealCompany });
  if (denial) {
    return NextResponse.json({ ok: false, error: denial.error }, { status: denial.status });
  }

  await setImpersonation(target.id);

  return NextResponse.json({ ok: true, user: withModuleAccess(mapUser(target)) });
}

/**
 * DELETE /api/auth/impersonate — stop impersonating, return to the real
 * session (admin or operator).
 *
 * No role check needed: this only ever clears the caller's OWN cookie, and
 * the proxy resolves the role from the raw viora_session, never from the
 * impersonation cookie — so the return path can't be locked out by the
 * identity currently being impersonated.
 */
export async function DELETE() {
  await clearImpersonation();
  return NextResponse.json({ ok: true });
}
