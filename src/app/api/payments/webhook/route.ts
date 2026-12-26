// VIORA — payment webhook (provider-agnostic)
//   POST /api/payments/webhook
//
// Provider-agnostic by design (only Tap is wired up today). The ACTIVE
// provider owns authentication and payload parsing — Tap: HMAC `hashstring` +
// uppercase charge/invoice statuses — so this route only applies the result:
// match our Payment row by provider id, update the status, and settle
// (revenue transaction + notification) on the first transition to paid.
//
// The mock provider ignores webhooks entirely — its sandbox /pay page goes
// through /api/payments/[id]/simulate instead.

import { prisma } from '@/lib/prisma';
import { ok, parseBody, handle } from '@/lib/data/api-helpers';
import { NextResponse } from 'next/server';
import { resolvePaymentProvider } from '@/lib/payments/provider';
import {
  settlePaidPayment,
  notifyPaymentFailed,
  notifyPaymentAfterCancel,
} from '@/lib/payments/settle';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => {
    // requireEnabled:false — inbound webhooks describe charges that ALREADY
    // exist at the gateway. An admin switching payments off doesn't recall
    // charges already in flight; refusing to parse them would drop real
    // payments on the floor (the guest paid, we'd never mark it paid).
    // Authentication is unaffected: the provider still verifies the
    // signature, and an unconfigured deployment returns ok:false -> 401.
    const provider = await resolvePaymentProvider({ requireEnabled: false });
    const body = await parseBody<unknown>(req);

    const event = provider.parseWebhook({
      body,
      headers: req.headers,
      url: new URL(req.url),
    });

    if (!event.ok) {
      console.warn(
        `[payments] rejected ${provider.name} webhook: ${event.error ?? 'unauthorized'}`,
      );
      return NextResponse.json(
        { ok: false, error: event.error ?? 'unauthorized' },
        { status: 401 },
      );
    }
    if (event.ignored || !event.providerId || !event.status) {
      return ok({ ignored: true });
    }

    const payment = await prisma.payment.findFirst({
      where: { providerId: event.providerId },
    });
    if (!payment) return ok({ ignored: true });

    if (event.status !== payment.status) {
      // A guest can still pay a link we already gave up on: Tap cannot cancel a
      // hosted `chg_` link (see providers/tap.ts voidPayment), so a cancelled
      // booking's checkout URL stays payable at the gateway. The money is real
      // and must be recorded — but recording it as ordinary revenue used to
      // hide the decision it forces (refund the guest, or reinstate the
      // booking), so this raises a distinct alert instead of settling silently.
      const paidAfterLocalCancel =
        event.status === 'paid' && ['canceled', 'voided', 'expired'].includes(payment.status);

      const updated = await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: event.status,
          method: event.method ?? payment.method,
          paidAt:
            event.status === 'paid'
              ? event.paidAt
                ? new Date(event.paidAt)
                : new Date()
              : payment.paidAt,
        },
      });
      if (event.status === 'paid' && payment.status !== 'paid') {
        await settlePaidPayment(updated.id);
        if (paidAfterLocalCancel) {
          console.warn(
            `[payments] ${updated.id} was paid at the gateway after being ${payment.status} locally`,
          );
          await notifyPaymentAfterCancel(updated.id);
        }
      }
      if (event.status === 'failed' && payment.status !== 'failed') {
        await notifyPaymentFailed(updated.id);
      }
    }

    return ok({ received: true });
  });
}
