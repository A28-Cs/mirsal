// VIORA — Companies collection API
//   GET  /api/companies        -> list registrants (admin onboarding panel)
//                                 ?status=...  ?type=...  filters
//   POST /api/companies         -> public registration (a prospect picks its
//                                  account type + fills in contact details)
//
// Registration starts a no-card 14-day free trial immediately: the company is
// activated on the spot (activateCompany creates its manager account), with
// `trialEndsAt` set so the daily cron (subscriptions/cron/charge) suspends the
// account if no plan is chosen before it lapses. No plan/payment step here —
// picking a plan later goes through POST /api/companies/[id]/subscribe.

import { prisma } from '@/lib/prisma';
import { mapCompany } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { activateCompany } from '@/lib/onboarding/activate';
import { TRIAL_DAYS, addDays } from '@/lib/subscriptions/billing';
import {
  createNotification,
  safeNotify,
} from '@/lib/notifications/create';
import type { Company, CompanyType, CompanyStatus } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

const VALID_TYPES: CompanyType[] = ['operator', 'cleaning', 'maintenance', 'owner'];

// Types a prospect (or the admin AddCompanyModal, which posts here too) may
// REGISTER. `owner` is deliberately excluded: individual owner accounts are
// created exclusively by their operating company (POST /api/users, which
// stamps User.managedByCompanyId) — self-serve owner signup would produce an
// owner linked to no operating company, exactly what the 2026-08-20
// permission model forbids. VALID_TYPES keeps 'owner' only so the admin GET
// list can still *filter* on legacy owner-shell rows (2026-08-24: owners are
// no longer billed at all — see lib/api-permissions.ts COMPANY_MANAGERS —
// but the handful of pre-existing shell Companies stay in the DB, inert).
const REGISTRABLE_TYPES: CompanyType[] = ['operator', 'cleaning', 'maintenance'];
const VALID_STATUS: CompanyStatus[] = [
  'pending',
  'awaiting_payment',
  'active',
  'suspended',
  'rejected',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const status = url.searchParams.get('status') as CompanyStatus | null;
    const type = url.searchParams.get('type') as CompanyType | null;
    const where: Record<string, unknown> = {};
    if (status && VALID_STATUS.includes(status)) where.status = status;
    if (type && VALID_TYPES.includes(type)) {
      where.type = type;
    } else {
      // Owner billing shells (Company.type 'owner') are an internal construct
      // to hold an individual owner's subscription — not a real tenant to
      // manage here — so they're excluded from the default onboarding list.
      where.type = { not: 'owner' };
    }

    const rows = await prisma.company.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    });
    // Attach a lightweight plan snapshot for the admin list.
    return ok(
      rows.map((c) => ({
        ...mapCompany(c),
        planName: c.plan?.name ?? null,
        planPriceMinor: c.plan?.priceMinor ?? null,
      })),
    );
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<Partial<Company>>(req);
    if (!body?.contactName?.trim()) return fail('missing_contact_name');
    if (!body?.contactEmail?.trim() || !EMAIL_RE.test(body.contactEmail)) {
      return fail('invalid_email');
    }
    if (!body?.contactPhone?.trim()) return fail('missing_phone');
    const type: CompanyType = body.type ?? 'operator';
    if (!REGISTRABLE_TYPES.includes(type)) return fail('invalid_type');

    const name = body.name?.trim() || '';
    if (!name) return fail('missing_name');

    // One registration per contact email.
    const emailLower = body.contactEmail.trim().toLowerCase();
    const existing = await prisma.company.findUnique({
      where: { contactEmail: emailLower },
    });
    if (existing) return fail('email_already_registered', 409);

    // Also block if this email already belongs to a User anywhere (e.g. staff
    // at another company, or that company's own manager) — without this,
    // activateCompany() below would silently re-bind that existing account to
    // the brand-new company instead of refusing the signup.
    const existingUser = await prisma.user.findUnique({ where: { email: emailLower } });
    if (existingUser) return fail('email_already_registered', 409);

    const created = await prisma.company.create({
      data: {
        name,
        type,
        status: 'pending',
        contactName: body.contactName.trim(),
        contactEmail: emailLower,
        contactPhone: normalizePhoneForStorage(body.contactPhone),
        crNumber: body.crNumber?.trim() || null,
        vatNumber: body.vatNumber?.trim() || null,
        // No plan/card at signup — a free trial starts immediately below.
        trialEndsAt: addDays(new Date(), TRIAL_DAYS),
      },
    });

    // Open the system right away: no admin review gate for this self-serve
    // no-card trial (the pending/awaiting_payment states above are only ever
    // reached by the legacy "pick a plan up front" trail, if anything still
    // posts here with a planId — this route no longer requires one).
    const activation = await activateCompany(created.id);
    if (!activation.ok) {
      // Don't silently leave a manager-less "ghost" company behind — surface
      // the failure to the registrant AND alert an admin so it gets fixed
      // instead of the company just never showing up anywhere that filters
      // by the manager's role (assignment pickers, staff lists, etc).
      await safeNotify(() =>
        createNotification({
          type: 'trial_started',
          title: 'Company activation failed',
          titleAr: 'فشل تفعيل شركة جديدة',
          message: `"${created.name}" registered but activation failed: ${activation.error ?? 'unknown_error'}.`,
          messageAr: `سجّلت "${created.name}" لكن فشل التفعيل: ${activation.error ?? 'خطأ غير معروف'}.`,
          actionUrl: '/onboarding',
          // Platform business, not any tenant's: admins only.
          audience: 'platform',
        }),
      );
      return fail('activation_failed', 500);
    }
    const finalCompany = await prisma.company.findUnique({ where: { id: created.id } });

    // Tell the admin a new trial started.
    await safeNotify(() =>
      createNotification({
        type: 'trial_started',
        title: 'New free trial started',
        titleAr: 'بدأت تجربة مجانية جديدة',
        message: `"${created.name}" started a 14-day free trial.`,
        messageAr: `بدأت "${created.name}" تجربة مجانية لمدة 14 يوماً.`,
        actionUrl: '/onboarding',
        // Platform business, not any tenant's: admins only.
        audience: 'platform',
      }),
    );

    return ok(
      { ...mapCompany(finalCompany!), managerUserId: activation.managerUserId },
      { status: 201 },
    );
  });
}
