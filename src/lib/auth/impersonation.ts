// VIORA — who a request is ACTING AS, in one place.
//
// "Login As" mints a signed cookie (IMPERSONATE_COOKIE) holding one target
// userId, separate from the real session so the caller's own login survives
// underneath. Two layers have to agree on what that cookie means:
//
//   • src/proxy.ts       — "may this role touch this resource type?"
//   • lib/auth/scope.ts  — "which rows may this user see?"
//
// They MUST resolve the same identity. When they didn't, the operator's
// «دخول كحساب المالك» half-worked: the handler ran as the owner while the
// proxy still judged the operator, so every endpoint the OWNER may read but
// the operator may not (their الحسابات الجارية balance, the owner ledger)
// answered 403 on a page built to show exactly that.

import { prisma } from '@/lib/prisma';
import { ownerBelongsToCompany } from '@/lib/auth/owner-membership';

/** The subset of a User row this module reasons about. */
interface SessionUserLike {
  id: string;
  role: string;
  companyId: string | null;
}

/**
 * Resolve who a request is acting as: the impersonated user when the cookie
 * names a target this caller may legitimately act as, otherwise the caller
 * themselves.
 *
 * Re-verified on EVERY request, not just when the cookie was minted, so an
 * owner who is unlinked, deactivated or role-changed mid-session silently
 * drops the caller back to their own identity. That preserves the original
 * invariant now that more than one role reads this cookie: a stale or forged
 * cookie can never grant more than the real session may have right now.
 *
 * Rules:
 *   • admin    — may act as any active user.
 *   • operator — ONLY an active owner its own company manages (the 3-source
 *                union in owner-membership.ts).
 *   • everyone else — never; the cookie is ignored outright.
 */
export async function resolveEffectiveUser<T extends SessionUserLike>(
  real: T,
  impersonatedId: string | null,
): Promise<T> {
  if (!impersonatedId || impersonatedId === real.id) return real;
  if (real.role !== 'admin' && real.role !== 'operator') return real;

  const target = await prisma.user.findUnique({ where: { id: impersonatedId } });
  if (!target || !target.isActive) return real;

  if (real.role === 'admin') return target as unknown as T;

  const mine =
    target.role === 'owner' &&
    !!real.companyId &&
    (await ownerBelongsToCompany(target, real.companyId));
  return mine ? (target as unknown as T) : real;
}
