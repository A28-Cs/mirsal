// VIORA — WhatsApp inbound webhook
//   POST /api/whatsapp/inbound  { from, to, body, timestamp, id, type }   (wwebjs)
//   POST /api/whatsapp/inbound?token=...  { Event, Data, DeviceId, ... }  (WaslaTech)
//
// Both the self-hosted whatsapp-web.js gateway and WaslaTech's hosted gateway
// POST events here. We verify the shared secret, log it, and persist it
// (channel='whatsapp') so there's an audit trail of conversations. Auto-replies
// / chatbot routing can build on this later. This endpoint is intentionally
// permissive about shape — it never throws back to the gateway.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

interface WwebjsInboundBody {
  from?: string;
  to?: string;
  body?: string;
  timestamp?: number;
  id?: string;
  type?: string;
}

/** WaslaTech's event envelope — see https://docs.waslatech.io/api/ (Webhooks Events). */
interface WaslaTechInboundBody {
  Event?: 'MessageIn' | 'MessageOut' | 'MessageDelivered' | 'MessageRead';
  DeviceId?: string;
  Data?: {
    MsgId?: string;
    From?: string;
    To?: string;
    Text?: string;
    Caption?: string;
    FromMe?: boolean;
    Ack?: string;
  };
}

// WaslaTech can't send a custom Authorization header when you register its
// webhook (PUT /devices/{id}/webhooks/set only takes a bare URL) — the shared
// secret has to travel as a query param on the URL you give it instead.
function tokenOk(req: Request): boolean {
  const expected = process.env.WHATSAPP_SERVICE_TOKEN;
  if (!expected) return true; // dev: open
  const auth = req.headers.get('authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (bearer === expected) return true;
  const url = new URL(req.url);
  return url.searchParams.get('token') === expected;
}

export async function POST(req: Request) {
  return handle(async () => {
    if (!tokenOk(req)) return fail('unauthorized', 401);

    const data = await parseBody<WwebjsInboundBody & WaslaTechInboundBody>(req);
    if (!data) return fail('empty body', 400);

    // WaslaTech shape (has Event/Data); wwebjs shape (flat from/body/id).
    if (data.Event) {
      const d = data.Data;
      if (data.Event === 'MessageIn' && d?.From && !d.FromMe) {
        console.log(
          `[whatsapp][inbound][waslatech] from=${d.From} body="${String(d.Text ?? d.Caption ?? '').slice(0, 120)}"`,
        );
        await prisma.message.create({
          data: {
            channel: 'whatsapp',
            status: 'delivered',
            to: d.From,
            body: d.Text ?? d.Caption ?? '',
            provider: 'waslatech-inbound',
            providerId: d.MsgId ?? null,
          },
        });
      } else if (
        (data.Event === 'MessageDelivered' || data.Event === 'MessageRead') &&
        d?.MsgId
      ) {
        // Best-effort delivery/read status update for a message we sent.
        // MessageStatus has no distinct "read" state — both map to 'delivered'.
        await prisma.message
          .updateMany({
            where: { providerId: d.MsgId },
            data: { status: 'delivered' },
          })
          .catch(() => 0);
      }
      return ok({ received: true });
    }

    if (!data.from) return fail('missing from', 400);

    console.log(
      `[whatsapp][inbound] from=${data.from} body="${String(data.body ?? '').slice(0, 120)}"`,
    );

    // Persist the inbound message for the audit trail. We reuse the messages
    // table: `to` holds the sender (the guest), provider records the source,
    // and the providerId carries the WhatsApp message id.
    await prisma.message.create({
      data: {
        channel: 'whatsapp',
        status: 'delivered',
        to: data.from,
        body: data.body ?? '',
        provider: 'wwebjs-inbound',
        providerId: data.id ?? null,
      },
    });

    return ok({ received: true });
  });
}
