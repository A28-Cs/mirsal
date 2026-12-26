// VIORA — high-level message dispatch (persist + send)
//
// Wraps the channel providers with DB persistence: every outbound message is
// recorded in the `messages` table with its delivery status, so there's an
// audit trail whether the provider is mock or real. Never throws — failures
// are recorded on the row and returned to the caller.

import { prisma } from '@/lib/prisma';
import type { MessageChannel } from '@/types';
import { getMessageProvider, resolveWhatsAppProvider, resolveEmailProvider } from './provider';
import type { SendMessageInput } from './types';

export interface DispatchInput extends SendMessageInput {
  channel: MessageChannel;
  /** Optional booking that triggered this message (for linkage/audit). */
  bookingId?: string;
}

export interface DispatchResult {
  id: string;
  ok: boolean;
  providerId?: string;
  error?: string;
}

// Every caller of dispatchMessage (booking creation's welcome message,
// payment-link creation, ...) awaits it before responding to the client. Some
// provider.send() implementations have no timeout of their own (OurSMS's
// fetch call) or one longer than the client's own request timeout (the
// WhatsApp gateways use 20s; the client aborts at 15s — see
// REQUEST_TIMEOUT_MS in lib/data/client.ts), so a slow/unresponsive
// SMS/email/WhatsApp provider could block the ENTIRE request past the
// client's own timeout, even though the actual resource (payment link,
// booking) had already been created successfully server-side. Capping the
// wait here, once, protects every caller without touching each route.
const DISPATCH_TIMEOUT_MS = 8_000;

/**
 * Send a message on a channel and persist the attempt. Returns the created
 * message row id plus the send outcome.
 *
 * Never blocks the caller for longer than DISPATCH_TIMEOUT_MS — if the
 * provider hasn't answered by then, this returns `{ ok: false, error:
 * 'dispatch_timeout' }` immediately, but the real send keeps running in the
 * background and still updates the message row (sent/failed) whenever it
 * actually finishes, so the audit trail stays accurate even though the
 * caller didn't wait for it.
 */
export async function dispatchMessage(
  input: DispatchInput,
): Promise<DispatchResult> {
  // WhatsApp and email can be configured/activated at runtime from Settings
  // (app_settings), so resolve them asynchronously; SMS still uses the
  // env-cached registry.
  const provider =
    input.channel === 'whatsapp'
      ? await resolveWhatsAppProvider()
      : input.channel === 'email'
        ? await resolveEmailProvider()
        : getMessageProvider(input.channel);

  // Record as queued first so we always have a row even if the process dies.
  const row = await prisma.message.create({
    data: {
      channel: input.channel,
      status: 'queued',
      to: input.to,
      subject: input.channel === 'email' ? input.subject ?? null : null,
      body: input.body,
      provider: provider.name,
      bookingId: input.bookingId ?? null,
    },
  });

  const sendAndPersist = (async (): Promise<DispatchResult> => {
    const result = await provider.send(input);
    await prisma.message.update({
      where: { id: row.id },
      data: {
        status: result.ok ? 'sent' : 'failed',
        providerId: result.providerId ?? null,
        error: result.ok ? null : result.error ?? 'send_failed',
      },
    });
    return { id: row.id, ok: result.ok, providerId: result.providerId, error: result.error };
  })();

  const timeout = new Promise<null>((resolve) =>
    setTimeout(() => resolve(null), DISPATCH_TIMEOUT_MS),
  );

  const winner = await Promise.race([sendAndPersist, timeout]);
  if (winner) return winner;

  // Timed out from the caller's point of view — let the send finish in the
  // background (it still updates the row when it does); swallow a late
  // rejection so it doesn't surface as an unhandled promise rejection.
  sendAndPersist.catch(() => undefined);
  return { id: row.id, ok: false, error: 'dispatch_timeout' };
}
