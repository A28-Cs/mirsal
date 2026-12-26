// VIORA — company onboarding lifecycle actions
//
// Admin-side transitions for a registered Company:
//   - approve / activate: open the system for the company. Creates the manager
//     user account (idempotent by email) scoped to the company, then flips the
//     company to `active`. The manager can immediately sign in via the existing
//     OTP flow (active, registered user).
//   - reject: decline the registration.
//
// Role mapping per company type — the manager account gets the top role for
// its kind so it can manage its own team:
//   operator    -> operator
//   cleaning    -> cleaning_supervisor
//   maintenance -> maintenance_supervisor
//   owner       -> owner (legacy only — no new 'owner'-type Company is ever
//                 created since 2026-08-24; see lib/api-permissions.ts
//                 COMPANY_MANAGERS)

import { prisma } from '@/lib/prisma';
import type { CompanyType, UserRole } from '@/types';

export function managerRoleForCompanyType(type: CompanyType): UserRole {
  switch (type) {
    case 'cleaning':
      return 'cleaning_supervisor';
    case 'maintenance':
      return 'maintenance_supervisor';
    case 'owner':
      return 'owner';
    case 'operator':
    default:
      return 'operator';
  }
}

export interface ActivateResult {
  ok: boolean;
  error?: string;
  managerUserId?: string;
  managerCreated?: boolean;
}

export interface ActivateOptions {
  /** ID of the admin staff member who is activating the company. When provided
   * and the company has no soldById yet, this activation is treated as the
   * "closing" of the sale and the field is set automatically (idempotent —
   * an existing attribution is never overwritten). */
  actorId?: string;
}

/**
 * Activate a company: ensure a manager user exists (scoped to the company) and
 * mark the company `active`. Idempotent — re-activating an already-active
 * company simply returns its existing manager.
 */
export async function activateCompany(companyId: string, options?: ActivateOptions): Promise<ActivateResult> {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) return { ok: false, error: 'company_not_found' };

  const role = managerRoleForCompanyType(company.type);
  const email = company.contactEmail.toLowerCase();

  // Find or create the manager user (idempotent by email).
  let manager = await prisma.user.findUnique({ where: { email } });
  let managerCreated = false;
  if (!manager) {
    manager = await prisma.user.create({
      data: {
        name: company.contactName,
        email,
        phone: company.contactPhone,
        role,
        companyId: company.id,
        isActive: true,
      },
    });
    managerCreated = true;
  } else if (
    !manager.companyId ||
    manager.companyId !== company.id ||
    !manager.isActive ||
    (manager.role !== 'admin' && manager.role !== role)
  ) {
    // Re-bind / re-activate an existing account to this company. Also
    // corrects the role if it's stale (e.g. the same email was created
    // earlier via /users with a different role, or a previous activation
    // ran before this company's type/role mapping existed) — otherwise the
    // company's manager silently keeps the wrong role forever and the
    // company becomes invisible everywhere that filters by role (assignment
    // pickers, staff lists). Never touches an admin account.
    manager = await prisma.user.update({
      where: { id: manager.id },
      data: {
        companyId: company.id,
        isActive: true,
        ...(manager.role !== 'admin' ? { role } : {}),
      },
    });
  }

  // Sales attribution: if this activation is the "first close" and the actor
  // is provided, record them as the rep who closed the deal. Idempotent —
  // never overwrite an existing attribution (manual reassignments win).
  const soldByUpdate =
    options?.actorId && !company.soldById
      ? { soldById: options.actorId, soldAt: new Date() }
      : {};

  await prisma.company.update({
    where: { id: company.id },
    data: {
      status: 'active',
      activatedAt: new Date(),
      approvedAt: company.approvedAt ?? new Date(),
      // Flipping to active always means "not suspended", regardless of the
      // prior cause — clear the badge. When this activation is resolving a
      // trial-expiry suspension (whether via the dedicated extension-request
      // approval or an admin's generic "reactivate"), also drop the now-past
      // trialEndsAt so tomorrow's cron sweep doesn't immediately re-suspend
      // the company; the extension-approval route sets a fresh trialEndsAt
      // itself right after calling this.
      suspensionReason: null,
      ...(company.suspensionReason === 'trial_expired' ? { trialEndsAt: null } : {}),
      ...soldByUpdate,
    },
  });

  return { ok: true, managerUserId: manager.id, managerCreated };
}
