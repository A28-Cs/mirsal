// VIORA — Shared payment-link creation (Tap hosted checkout)
//
// Single source of truth for "create a Payment row + hosted checkout link for
// a booking, optionally send it to the guest". Extracted out of
// POST /api/payments so the same logic can also be triggered automatically
// by the automation engine (see automation/actions.ts's `send_payment_link`)
// without duplicating the amount-resolution / Tap-call / dispatch chain.

import { prisma } from '@/lib/prisma';
import { mapPayment } from '@/lib/data/mappers';
import { resolvePaymentProvider } from '@/lib/payments/provider';
import { dispatchMessage } from '@/lib/messages/send';
import {
  paymentLinkSms,
  paymentLinkSubject,
  paymentLinkEmailHtml,
  formatAmount,
} from '@/lib/messages/templates';
import {
  createNotification,
  safeNotify,
  paymentLinkSentNotification,
  propertyScope,
} from '@/lib/notifications/create';
import { summarizeBookingPayments, resolveAmountMinor } from '@/lib/payments/amounts';
import type { Payment } from '@/types';

export interface CreatePaymentLinkInput {
  bookingId: string;
  /**
   * Explicit amount in halalas — a custom charge. Omit for the default: the
   * booking's full outstanding balance, collected in a single payment.
   */
  amount?: number;
  currency?: string;
  description?: string;
  /**
   * Email the hosted checkout URL to the guest. Default: true.
   * Email is the ONLY delivery channel for payment links (client decision
   * 2026-08-21): no SMS/WhatsApp copy is sent. A booking with no guest email
   * still gets its link created — the operator copies it from the booking
   * card — it just isn't delivered automatically.
   */
  send?: boolean;
  createdBy?: string | null;
  createdName?: string | null;
  expiresAt?: string;
  /**
   * Absolute origin (no trailing slash) used to build the callback/success/
   * back URLs, e.g. "https://app.viora.sa". Callers with an incoming request
   * should resolve it from headers (see POST /api/payments); callers without
   * one (automation rules, cron) should pass `process.env.APP_BASE_URL`.
   */
  baseUrl?: string;
}

export type CreatePaymentLinkResult =
  | { ok: true; payment: Payment; sentChannels: string[] }
  | {
      ok: false;
      error: string;
      status: number;
      /**
       * Set with `error: 'active_link_exists'` — the id of the still-payable
       * link that blocked this one, so a caller can surface/copy it instead
       * of minting a duplicate.
       */
      existingPaymentId?: string;
    };

export async function createPaymentLinkForBooking(
  input: CreatePaymentLinkInput,
): Promise<CreatePaymentLinkResult> {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    include: { unit: { include: { property: true } } },
  });
  if (!booking) return { ok: false, error: 'booking_not_found', status: 404 };

  const currency = input.currency || 'SAR';

  // A link always collects the outstanding balance in one payment, resolved
  // against what's already been paid for this booking. An explicit amount is
  // the only exception, and marks the row as a custom charge.
  const existing = await prisma.payment.findMany({
    where: { bookingId: booking.id },
    select: { id: true, amount: true, status: true },
    orderBy: { createdAt: 'desc' },
  });

  // ONE link per booking (client decision 2026-08-21): while a link is still
  // payable (`initiated`), no second one may be minted — the guest would
  // otherwise hold two live checkout URLs for the same balance and could pay
  // both. A new link becomes possible again only once the current one is
  // paid (nothing left to charge), or was cancelled/expired/failed/voided.
  const active = existing.find((p) => p.status === 'initiated');
  if (active) {
    return { ok: false, error: 'active_link_exists', status: 409, existingPaymentId: active.id };
  }

  const summary = summarizeBookingPayments(booking.totalAmount, existing);
  // An explicitly-provided amount that isn't a valid positive number is a
  // caller error, not "no custom amount" — falling through to the default
  // would turn e.g. `amount: 0` (an integration miscomputing a balance, or a
  // client bug) into a full-balance charge instead of rejecting it. `amount`
  // omitted entirely is the only case that means "use the outstanding balance".
  const isCustom = input.amount !== undefined;
  if (isCustom && !(typeof input.amount === 'number' && input.amount > 0)) {
    return { ok: false, error: 'invalid_amount', status: 400 };
  }
  const amount = resolveAmountMinor(summary, isCustom ? input.amount : undefined);
  if (!amount) return { ok: false, error: 'nothing_to_charge', status: 400 }; // already fully paid
  if (amount < 100) return { ok: false, error: 'amount_too_small', status: 400 }; // gateway minimum (1 SAR)

  const propertyName = booking.unit.property.nameAr;
  const description =
    input.description ||
    `دفعة — ${propertyName} / الوحدة ${booking.unit.unitNumber} (${booking.guestName})`;

  const origin = input.baseUrl || process.env.APP_BASE_URL || '';
  const callbackUrl = origin ? `${origin}/api/payments/webhook` : undefined;
  const backUrl = origin ? `${origin}/pay/back` : undefined;

  // Create the Payment row FIRST (status 'initiated', no providerId/url yet)
  // so its id is known before we ask the provider for a checkout link — the
  // guest-facing success page needs that id (`?payment=<id>`) to poll for
  // confirmation instead of assuming success on arrival (see /pay/success).
  // Rolled back below if the provider call fails.
  // 'full' vs 'remaining' is cosmetic — both charge the same thing, the
  // outstanding balance — but the list badges 'full' as "كامل", which claims
  // the guest paid the ENTIRE booking. Once something has already been paid
  // (a legacy عربون, a manual cash entry), this link only ever collects the
  // rest, so it earns the "متبقٍ" badge instead.
  const type = isCustom ? 'custom' : summary.paidMinor > 0 ? 'remaining' : 'full';
  const row = await prisma.payment.create({
    data: {
      amount,
      currency,
      description,
      type,
      status: 'initiated',
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      createdBy: input.createdBy ?? null,
      createdName: input.createdName ?? null,
      bookingId: booking.id,
    },
  });
  const successUrl = origin ? `${origin}/pay/success?payment=${row.id}` : undefined;

  // Creating a NEW payment respects the `payments_enabled` master switch
  // (the default) — unlike webhook/status/void, which operate on charges
  // that already exist at the gateway.
  const provider = await resolvePaymentProvider();
  const created = await provider.createPayment({
    amount,
    currency,
    description,
    callbackUrl,
    successUrl,
    backUrl,
    expiresAt: input.expiresAt,
    baseUrl: origin,
    // Tap requires a payer (name + email/phone); mock ignores it.
    customer: {
      name: booking.guestName,
      email: booking.guestEmail ?? undefined,
      phone: booking.guestPhone ?? undefined,
    },
    reference: booking.id,
  });

  if (!created.ok) {
    await prisma.payment.delete({ where: { id: row.id } }).catch(() => null);
    return { ok: false, error: created.error || 'create_failed', status: 502 };
  }

  const updatedRow = await prisma.payment.update({
    where: { id: row.id },
    data: {
      status: created.status ?? 'initiated',
      url: created.url ?? null,
      providerId: created.providerId ?? null,
      provider: provider.name,
    },
  });

  // Email the link to the guest unless explicitly disabled. Email is the only
  // channel for payment links — no SMS/WhatsApp copy (see `send` above).
  // dispatchMessage caps its own wait (DISPATCH_TIMEOUT_MS) so a slow mail
  // provider can't push the caller past the client's request timeout.
  const sentChannels: string[] = [];
  const shouldSend = input.send !== false && !!created.url;
  if (shouldSend && created.url) {
    const amountStr = formatAmount(amount, currency);
    const url = created.url;

    const emailResult = booking.guestEmail
      ? await dispatchMessage({
          channel: 'email',
          to: booking.guestEmail,
          subject: paymentLinkSubject(propertyName),
          body: paymentLinkSms({
            guestName: booking.guestName,
            propertyName,
            amount,
            currency,
            url,
          }),
          html: paymentLinkEmailHtml({
            guestName: booking.guestName,
            propertyName,
            amount,
            currency,
            url,
            description,
          }),
          bookingId: booking.id,
        }).catch(() => ({ ok: false }) as { ok: boolean })
      : null;
    if (emailResult?.ok) sentChannels.push('بريد');

    if (sentChannels.length > 0) {
      await safeNotify(() =>
        createNotification(
          paymentLinkSentNotification({
            guestName: booking.guestName,
            amount: amountStr,
            channels: sentChannels.join(' + '),
            scope: propertyScope(booking.propertyId, booking.unit.property.companyId),
          }),
        ),
      );
    }
  }

  return { ok: true, payment: mapPayment(updatedRow), sentChannels };
}
