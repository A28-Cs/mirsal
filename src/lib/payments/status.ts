// VIORA — shared "re-poll provider + settle on transition" logic.
//
// Both GET /api/payments/[id] (authenticated, full payment, dashboard use)
// and GET /api/payments/[id]/public-status (unauthenticated, {status} only,
// guest-facing /pay/success polling) need to: if the payment isn't terminal
// yet and we know its provider id, ask the provider for a fresh reading, and
// on the FIRST transition to 'paid' run settlePaidPayment. This lives in one
// place so the terminal-status list and the settle gate can't drift between
// the two routes.
//
// Callers do their OWN fetch (and, where relevant, tenant/auth check) BEFORE
// calling this — it never queries by id itself, so an unauthorized request
// never triggers the provider call as a side effect.

import type { Payment as PPayment } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resolvePaymentProvider } from '@/lib/payments/provider';
import { settlePaidPayment, notifyPaymentFailed } from '@/lib/payments/settle';

const TERMINAL_STATUSES = ['paid', 'refunded', 'canceled', 'voided', 'expired'];

/**
 * Last time we asked the provider about a given payment. Used only by callers
 * that pass `throttleMs` — today the unauthenticated public-status route, so
 * anyone holding a payment id can't drive unbounded outbound gateway calls by
 * polling it in a loop. Deliberately in-process (single-node deployment) so
 * this needs no schema column; the DB row is still returned fresh either way,
 * and the webhook settles independently of any polling.
 */
const lastProviderRead = new Map<string, number>();

export interface RefreshOptions {
  /** Skip the provider round-trip if one was made for this payment that recently. */
  throttleMs?: number;
}

export async function refreshPaymentStatus(
  payment: PPayment,
  opts: RefreshOptions = {},
): Promise<PPayment> {
  // Expiry is enforced here, at read time: `expiresAt` used to be stored and
  // shown but never acted on (and in Tap's `charge` mode it isn't even sent to
  // the gateway), so an "expiring" link never actually expired.
  if (payment.status === 'initiated' && payment.expiresAt && payment.expiresAt.getTime() < Date.now()) {
    const expired = await prisma.payment.update({
      where: { id: payment.id },
      data: { status: 'expired' },
    });
    if (payment.providerId) {
      // Best-effort only: Tap cannot cancel a hosted charge (invoice mode can).
      const provider = await resolvePaymentProvider({ requireEnabled: false });
      await provider.voidPayment?.(payment.providerId).catch(() => null);
    }
    return expired;
  }

  if (!payment.providerId || TERMINAL_STATUSES.includes(payment.status)) return payment;

  if (opts.throttleMs) {
    const last = lastProviderRead.get(payment.id) ?? 0;
    if (Date.now() - last < opts.throttleMs) return payment;
  }
  lastProviderRead.set(payment.id, Date.now());

  // requireEnabled:false — this reads the status of a payment that ALREADY
  // exists at the gateway. If an admin has since switched payments off, the
  // charge is still out there and may well have been paid; refusing to read
  // it would leave real money recorded as unpaid.
  const provider = await resolvePaymentProvider({ requireEnabled: false });
  const reading = await provider.readStatus(payment.providerId);
  if (!reading.ok || !reading.status || reading.status === payment.status) return payment;

  const updated = await prisma.payment.update({
    where: { id: payment.id },
    data: {
      status: reading.status,
      method: reading.method ?? payment.method,
      paidAt:
        reading.status === 'paid'
          ? reading.paidAt
            ? new Date(reading.paidAt)
            : new Date()
          : payment.paidAt,
    },
  });
  if (reading.status === 'paid' && payment.status !== 'paid') {
    await settlePaidPayment(updated.id);
  }
  if (reading.status === 'failed' && payment.status !== 'failed') {
    await notifyPaymentFailed(updated.id);
  }
  return updated;
}
