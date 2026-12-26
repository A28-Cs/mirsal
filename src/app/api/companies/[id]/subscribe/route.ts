// VIORA — start or renew a subscription for a company
//   POST /api/companies/[id]/subscribe   { planId? }
//
// Public, self-serve. Two callers:
//   - a prospect that just registered on the (legacy) plan-first /register
//     flow, where `company.planId` is already set — planId in the body is
//     then optional.
//   - a no-card trial company (current /register flow — see POST
//     /api/companies) picking a plan for the first time (mid-trial or from
//     the post-trial upsell screen), OR a company whose paid period lapsed
//     (TrialExpiredScreen shown again with suspensionReason 'payment_due')
//     paying to resume. `company.planId` is null on first subscribe, so
//     `planId` MUST be supplied in the body then; persisted onto the company.
//
// From there, two paths:
//   Free plan (priceMinor === 0)  -> nothing to charge; activateCompany()
//                                    opens the account on the spot (same
//                                    instant-activation helper /register
//                                    uses) — no admin approval wait. This is
//                                    also the "take the free plan instead of
//                                    paying" offer shown right before
//                                    checkout (see TrialExpiredScreen).
//   Paid plan                     -> a plain one-off Tap charge (no card is
//                                    ever saved) for one month, via the same
//                                    `provider.createPayment` booking-payment
//                                    links use. On success (settle.ts) the
//                                    subscription becomes `active` for one
//                                    month and the company activates
//                                    instantly. Renewal is manual: the same
//                                    endpoint is called again once the period
//                                    lapses (subscriptions/cron/charge marks
//                                    it `past_due` and prompts the owner).

import { prisma } from '@/lib/prisma';
import { mapCompany } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { resolvePaymentProvider } from '@/lib/payments/provider';
import { resolvePublicOrigin } from '@/lib/http/origin';
import { resolvePlanAmount } from '@/lib/subscriptions/unit-limit';
import { TRIAL_DAYS, addDays } from '@/lib/subscriptions/billing';
import { activateCompany } from '@/lib/onboarding/activate';
import type { Company, Plan, Subscription } from '@prisma/client';

export const dynamic = 'force-dynamic';

type CompanyWithRelations = Company & { plan: Plan | null; subscription: Subscription | null };

/**
 * A no-card trial company has no `planId` yet. Resolve + persist one from the
 * request body (validated against visibility + audience), so every caller
 * below this point can assume `company.plan` is set. No-op (and no body read)
 * when the company already has a plan.
 */
async function resolveCompanyPlan(
  req: Request,
  company: CompanyWithRelations,
): Promise<{ ok: true; company: CompanyWithRelations } | { ok: false; error: string }> {
  if (company.plan) return { ok: true, company };

  const body = await parseBody<{ planId?: string }>(req);
  const planId = body?.planId;
  if (!planId) return { ok: false, error: 'no_plan' };
  const chosen = await prisma.plan.findUnique({ where: { id: planId } });
  if (!chosen || !chosen.visible) return { ok: false, error: 'invalid_plan' };
  if (chosen.audience !== 'all' && chosen.audience !== company.type) return { ok: false, error: 'invalid_plan' };

  const updated = await prisma.company.update({
    where: { id: company.id },
    data: { planId: chosen.id },
    include: { plan: true, subscription: true },
  });
  return { ok: true, company: updated };
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const found = await prisma.company.findUnique({
      where: { id },
      include: { plan: true, subscription: true },
    });
    if (!found) return fail('company_not_found', 404);
    // A no-card trial company is `active` (system already open) but may
    // still not have picked a plan — only block re-subscribing a company
    // that is BOTH active AND already on a plan.
    if (found.status === 'active' && found.plan) return fail('already_active', 409);

    const resolved = await resolveCompanyPlan(req, found);
    if (!resolved.ok) return fail(resolved.error, 400);
    const company = resolved.company;
    const plan = company.plan!;

    // Free plan — nothing to charge. Open the account right away instead of
    // waiting on admin review (activateCompany is idempotent: it (re)creates
    // the manager account, clears any suspension, and drops a past
    // trialEndsAt so tomorrow's cron sweep doesn't immediately re-suspend a
    // company that was suspended for `trial_expired`).
    if (plan.priceMinor === 0) {
      const activation = await activateCompany(company.id);
      if (!activation.ok) return fail(activation.error || 'activate_failed', 400);
      const activated = await prisma.company.findUnique({ where: { id: company.id } });
      return ok({ free: true, company: mapCompany(activated!) });
    }

    if (plan.priceMinor < 100) return fail('amount_too_small');

    // Creating a NEW subscription charge respects the master switch.
    const provider = await resolvePaymentProvider();
    const origin = resolvePublicOrigin(req);

    // Reuse an existing subscription row when the payer comes back to retry —
    // either still trialing (never charged), or lapsed and paying to resume.
    // Anything else (active/canceled) already has a live or terminal
    // subscription and shouldn't be re-subscribing through the public flow.
    let subscription = company.subscription;
    if (subscription && subscription.status !== 'trialing' && subscription.status !== 'past_due') {
      return fail('subscription_exists', 409);
    }
    if (!subscription) {
      const now = new Date();
      const trialEnd = addDays(now, TRIAL_DAYS);
      subscription = await prisma.subscription.create({
        data: {
          companyId: company.id,
          planId: plan.id,
          status: 'trialing',
          trialEndsAt: trialEnd,
          currentPeriodStart: now,
          currentPeriodEnd: trialEnd,
        },
      });
    }

    const { amount, description } = await resolvePlanAmount(company, plan);

    // Create the Payment row first (empty url/providerId) so its id can be
    // embedded in the redirect URL the provider is asked to build.
    const wasTrialing = subscription.status === 'trialing';
    const payment = await prisma.payment.create({
      data: {
        amount,
        currency: plan.currency || 'SAR',
        description,
        type: 'subscription',
        status: 'initiated',
        provider: provider.name,
        companyId: company.id,
        subscriptionId: subscription.id,
      },
    });

    const successUrl = origin ? `${origin}/register/trial/callback?payment=${payment.id}` : undefined;
    const created = await provider.createPayment({
      amount,
      currency: plan.currency || 'SAR',
      description,
      customer: {
        name: company.contactName,
        email: company.contactEmail,
        phone: company.contactPhone,
      },
      successUrl,
      callbackUrl: origin ? `${origin}/api/payments/webhook` : undefined,
      baseUrl: origin,
      reference: payment.id,
    });
    if (!created.ok || !created.url) {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } });
      return fail(created.error || 'charge_failed', 502);
    }

    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: created.status ?? 'initiated',
        url: created.url,
        providerId: created.providerId ?? null,
      },
    });

    // Move the company into the "waiting for this charge to complete" state.
    await prisma.company.update({
      where: { id: company.id },
      data: { status: 'awaiting_payment' },
    });

    return ok(
      { trial: wasTrialing, paymentId: payment.id, url: created.url },
      { status: 201 },
    );
  });
}
