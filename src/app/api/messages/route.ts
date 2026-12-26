// VIORA — Messages API
//   GET  /api/messages                -> recent outbound messages (audit log)
//   GET  /api/messages?bookingId=...   -> messages for one booking
//   POST /api/messages                 -> send a message now { channel, to, subject?, body, bookingId? }
//
// Tenant isolation: Message itself carries no tenant column — its only link
// into the tenant graph is `bookingId` -> Booking -> Property. So a non-admin
// caller (operator or owner) is scoped to messages attached to a booking
// inside their own property scope (relationPropertyWhere), and messages with
// NO booking (system mail, provider tests) stay admin-only. Before this,
// GET returned every guest email/SMS on the platform to any operator/owner,
// and ?bookingId= was a direct IDOR.

import { prisma } from '@/lib/prisma';
import { mapMessage } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { dispatchMessage } from '@/lib/messages/send';
import { getRequestScope, relationPropertyWhere, mergeWhere, MATCH_NONE } from '@/lib/auth/scope';
import type { MessageChannel } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const bookingId = url.searchParams.get('bookingId') ?? undefined;
    const limitRaw = Number(url.searchParams.get('limit') ?? '100');
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 100, 1), 500);

    const base: Record<string, unknown> | undefined = bookingId ? { bookingId } : undefined;
    // undefined = admin (no filter); MATCH_NONE sentinel = fail closed;
    // otherwise nest the property scope under the message's booking.
    const tenant = relationPropertyWhere(scope);
    const tenantOnMessage =
      tenant === undefined ? undefined : 'id' in tenant ? MATCH_NONE : { booking: tenant };

    const rows = await prisma.message.findMany({
      where: mergeWhere(base, tenantOnMessage),
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return ok(rows.map(mapMessage));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const body = await parseBody<{
      channel?: MessageChannel;
      to?: string;
      subject?: string;
      body?: string;
      bookingId?: string;
    }>(req);

    if (!body?.channel || !body?.to || !body?.body) {
      return fail('missing_fields');
    }
    if (body.channel !== 'email' && body.channel !== 'sms') {
      return fail('invalid_channel');
    }

    // A non-admin may only attach the message to a booking inside their own
    // scope — otherwise a crafted bookingId would thread a message into
    // another tenant's booking history.
    if (body.bookingId && !scope.isAdmin) {
      const tenant = relationPropertyWhere(scope);
      const booking = await prisma.booking.findFirst({
        where: mergeWhere({ id: body.bookingId }, tenant),
        select: { id: true },
      });
      if (!booking) return fail('forbidden', 403);
    }

    const result = await dispatchMessage({
      channel: body.channel,
      to: body.to,
      subject: body.subject,
      body: body.body,
      bookingId: body.bookingId,
    });

    if (!result.ok) return fail(result.error || 'send_failed', 502);
    return ok({ id: result.id, providerId: result.providerId }, { status: 201 });
  });
}
