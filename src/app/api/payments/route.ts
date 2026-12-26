// VIORA — Payments API (Tap payment links)
//   GET  /api/payments                    -> list payments (newest first), tenant-scoped
//   GET  /api/payments?bookingId=...       -> payments for one booking (still tenant-scoped)
//   POST /api/payments                     -> create a payment link for a booking and
//                                             (optionally) send it to the guest.
//
// POST body:
//   { bookingId, amount?, description?, send?: boolean,
//     createdBy?, createdName?, expiresAt? }
//   - amount in halalas (smallest unit) creates a custom charge. If omitted,
//     the link collects the booking's full outstanding balance — a payment
//     link is always ONE payment, there is no deposit/remaining split.
//   - send (default true): email the hosted checkout URL to the guest (email
//     is the only delivery channel for payment links).
//   - 409 active_link_exists (+ existingPaymentId): the booking already has a
//     still-payable link — ONE link per booking; cancel/pay it first.

import { prisma } from '@/lib/prisma';
import { mapPayment } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { createPaymentLinkForBooking } from '@/lib/payments/create';
import { resolvePublicOrigin } from '@/lib/http/origin';
import { getRequestScope, MATCH_NONE } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

/**
 * Payment has no single scoping shape: a subscription payment is tied
 * directly to `companyId`; a guest payment (the vast majority) is reached
 * only via `booking.property`. Pre-existing gap fixed here: GET used to have
 * NO tenant filter at all, so any authenticated operator/owner could list
 * every other tenant's payments.
 */
async function paymentWhere() {
  const scope = await getRequestScope();
  if (!scope) return { where: MATCH_NONE as Record<string, unknown> };
  if (scope.isAdmin) return { where: undefined };

  if (scope.role === 'owner') {
    // Owners only ever reach payments through a booking's property — they
    // have no subscription Payment rows of their own on this route.
    return { where: { booking: { property: { ownerId: scope.userId } } } };
  }

  if (scope.companyId) {
    return {
      where: {
        OR: [{ companyId: scope.companyId }, { booking: { property: { companyId: scope.companyId } } }],
      },
    };
  }

  return { where: MATCH_NONE as Record<string, unknown> };
}

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const bookingId = url.searchParams.get('bookingId') ?? undefined;
    const limitRaw = Number(url.searchParams.get('limit') ?? '200');
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 200, 1), 500);

    const { where: tenantWhere } = await paymentWhere();
    const where = bookingId
      ? tenantWhere
        ? { AND: [tenantWhere, { bookingId }] }
        : { bookingId }
      : tenantWhere;

    const rows = await prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return ok(rows.map(mapPayment));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<{
      bookingId?: string;
      /** Explicit amount in halalas — creates a custom charge. */
      amount?: number;
      /**
       * Accepted and ignored. Stale clients (older mobile builds, automation
       * rules saved before the single-payment change) may still send
       * deposit/remaining/full; every link now collects the outstanding
       * balance, or `amount` as a custom charge.
       */
      type?: string;
      currency?: string;
      description?: string;
      send?: boolean;
      createdBy?: string;
      createdName?: string;
      expiresAt?: string;
    }>(req);

    if (!body?.bookingId) return fail('missing_bookingId');

    // Tenant guard: the booking must belong to the caller's own company.
    // Without this, any operator could pass another tenant's bookingId and mint
    // a real, payable Tap link for it — and the guest's own phone/email would
    // receive it (createPaymentLinkForBooking dispatches SMS/email itself).
    //
    // A request with no session (the automation engine calls
    // createPaymentLinkForBooking directly, not through this HTTP route) is
    // unaffected — the check only runs when there IS a session.
    const scope = await getRequestScope();
    if (scope && !scope.isAdmin) {
      const booking = await prisma.booking.findUnique({
        where: { id: body.bookingId },
        select: { property: { select: { companyId: true } } },
      });
      if (!booking) return fail('booking_not_found', 404);
      if (!scope.companyId || booking.property?.companyId !== scope.companyId) {
        return fail('forbidden', 403);
      }
    }

    // Absolute origin for callback/success/back URLs — APP_BASE_URL first,
    // then the forwarded public host (see lib/http/origin.ts).
    const origin = resolvePublicOrigin(req);

    // A stale client sending a non-'custom' type never meant `amount` to be
    // charged — a pre-migration mobile build kept the amount field's text
    // controller alive across pill switches, so `{type:'deposit', amount:300}`
    // can arrive with 300 being leftover state from an abandoned custom entry,
    // not an intended charge. The old server ignored `amount` in that exact
    // shape (the 'deposit'/'remaining'/'full' branches never read it), so keep
    // ignoring it here too. A client sending no `type` (post-migration) or an
    // explicit 'custom' still gets `amount` honoured normally.
    const amount = !body.type || body.type === 'custom' ? body.amount : undefined;

    const result = await createPaymentLinkForBooking({
      bookingId: body.bookingId,
      amount,
      currency: body.currency,
      description: body.description,
      send: body.send,
      createdBy: body.createdBy,
      createdName: body.createdName,
      expiresAt: body.expiresAt,
      baseUrl: origin,
    });

    if (!result.ok) {
      return fail(
        result.error,
        result.status,
        result.existingPaymentId ? { existingPaymentId: result.existingPaymentId } : undefined,
      );
    }

    return ok({ ...result.payment, sentChannels: result.sentChannels }, { status: 201 });
  });
}
