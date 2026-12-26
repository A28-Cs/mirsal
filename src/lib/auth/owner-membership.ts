// VIORA — the owner <-> operating-company link, in one place.
//
// Under the operator-exclusive owner model (2026-08-20) an owner belongs to the
// operating company that manages them. That link has THREE sources, because the
// model arrived after the data did:
//
//   1. managedByCompanyId — the modern link, stamped by POST /api/users when an
//      operator creates the owner. This is the authoritative one going forward.
//   2. companyId — legacy owners who were staffed into an operating company
//      before owners got their own billing shell. Only trusted when the user is
//      actually role 'owner' (for every other role companyId means employment).
//   3. Property.ownerId — an owner who merely owns a property this company
//      operates, without ever having been "created by" it.
//
// GET /api/companies/[id]/owners lists the union of all three; anything that
// authorizes ONE owner against ONE company must use the same union or the two
// drift apart (a company would list an owner it then cannot open). Keep this
// module as the only definition.

import { prisma } from '@/lib/prisma';

/** The fields the union rule reads. Kept structural so callers can pass a
 *  Prisma row, a mapped user, or a hand-built object in tests. */
export interface OwnerMembershipTarget {
  id: string;
  role: string;
  companyId: string | null;
  managedByCompanyId: string | null;
}

/**
 * Does this user belong to `companyId` as one of its owners?
 *
 * Mirrors the listing union exactly. Note the property source (3) is checked
 * regardless of role — same as the listing, which discovers property owners
 * without inspecting their role first.
 */
export async function ownerBelongsToCompany(
  target: OwnerMembershipTarget,
  companyId: string,
): Promise<boolean> {
  const staffedHere =
    target.role === 'owner' &&
    (target.companyId === companyId || target.managedByCompanyId === companyId);
  if (staffedHere) return true;

  const ownedHere = await prisma.property.findFirst({
    where: { companyId, ownerId: target.id },
    select: { id: true },
  });
  return !!ownedHere;
}

/**
 * The operating company/companies an owner is affiliated with, for the owner's
 * own dashboard («أنت تابع لشركة التشغيل: X»).
 *
 * Same three sources as above, read from the owner's side. `managedByCompanyId`
 * wins when set; otherwise we fall back to the companies that operate their
 * properties, which is how every owner created before 2026-08-20 is linked.
 *
 * Property.companyId — NOT operatorId — is the operating COMPANY (operatorId
 * points at a manager USER inside it, see the note in lib/auth/scope.ts).
 *
 * Returns [] for an owner with no link yet — a real state, rendered as
 * «غير مرتبط بشركة تشغيل حالياً». A legacy owner whose properties are spread
 * across several companies legitimately returns more than one.
 */
export async function operatorCompaniesForOwner(
  ownerId: string,
): Promise<{ id: string; name: string }[]> {
  const me = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { companyId: true, managedByCompanyId: true },
  });
  if (!me) return [];

  let ids: string[];
  if (me.managedByCompanyId) {
    ids = [me.managedByCompanyId];
  } else {
    const rows = await prisma.property.findMany({
      where: { ownerId, companyId: { not: null } },
      select: { companyId: true },
      distinct: ['companyId'],
    });
    ids = rows.map((r) => r.companyId!).filter(Boolean);
  }
  if (ids.length === 0) return [];

  // Never surface the owner's own billing shell as their "operating company" —
  // an owner's companyId is a Company row of type 'owner' holding nothing but
  // their subscription.
  return prisma.company.findMany({
    where: { id: { in: ids }, type: { not: 'owner' } },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
}
