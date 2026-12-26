// VIORA — WhatsApp test send
//   POST /api/whatsapp/send  { to, body, bookingId? }
//
// Sends a WhatsApp message through the active provider (mock or wwebjs gateway)
// and records it in the messages table via dispatchMessage. Used by the
// dashboard "test message" panel and can be reused by features later.

import { dispatchMessage } from '@/lib/messages/send';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getSessionUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

interface Body {
  to?: string;
  body?: string;
  bookingId?: string;
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user) return fail('unauthorized', 401);

    const data = await parseBody<Body>(req);
    if (!data?.to || !data?.body) return fail('missing to/body', 400);

    const res = await dispatchMessage({
      channel: 'whatsapp',
      to: data.to,
      body: data.body,
      bookingId: data.bookingId,
    });

    return ok({
      id: res.id,
      ok: res.ok,
      providerId: res.providerId ?? null,
      error: res.error ?? null,
    });
  });
}
