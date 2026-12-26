// VIORA — Channex inbound webhook
//   POST /api/channel-manager/channex/webhook
//
// Receives Channex's event envelope ({event, payload, property_id, timestamp})
// and, for `event: 'booking'`, pulls the specific revision via
// GET /booking_revisions/:id and applies it — see channex-inbound.ts.
// Auth: a shared secret Channex echoes back as a custom header (configured at
// webhook-registration time, since Channex's webhook config has no signature
// scheme — see docs/CHANNEX_ARI_SYNC.md). Always 200s (never throws back to
// Channex) except on an auth failure.

import { prisma } from '@/lib/prisma';
import { fail, handle, ok } from '@/lib/data/api-helpers';
import { resolveChannexConfig } from '@/lib/settings/app-settings';
import { ChannexChannelManagerProvider } from '@/lib/channel-manager/providers/channex';
import { processChannexBookingRevision } from '@/lib/channel-manager/channex-inbound';
import { createNotification, propertyScope, safeNotify } from '@/lib/notifications/create';

export const dynamic = 'force-dynamic';

interface ChannexWebhookBody {
  event?: string;
  payload?: { booking_id?: string; revision_id?: string; [key: string]: unknown };
  property_id?: string;
}

function secretOk(req: Request): boolean {
  const expected = process.env.CHANNEX_WEBHOOK_SECRET;
  if (!expected) return true; // dev: open
  return req.headers.get('x-viora-channex-secret') === expected;
}

export async function POST(req: Request) {
  return handle(async () => {
    if (!secretOk(req)) return fail('unauthorized', 401);

    const body = (await req.json().catch(() => null)) as ChannexWebhookBody | null;
    if (!body?.event) return ok({ received: true });

    console.log(`[channex][webhook] event=${body.event} property=${body.property_id ?? ''}`);

    if (body.event === 'booking') {
      const revisionId = body.payload?.revision_id;
      if (!revisionId) return ok({ received: true, skipped: 'missing_revision_id' });

      const cfg = await resolveChannexConfig();
      if (!cfg.enabled || !cfg.complete || !cfg.baseUrl || !cfg.apiKey) {
        return ok({ received: true, skipped: 'channex_not_configured' });
      }

      // Resolve the Channex property ID: prefer per-property (multi-tenant),
      // fall back to the global env setting for backward compat.
      let resolvedPropertyId: string | undefined = cfg.propertyId ?? undefined;
      if (body.property_id) {
        const prop = await prisma.property
          .findFirst({
            where: { channexPropertyId: body.property_id },
            select: { channexPropertyId: true },
          })
          .catch(() => null);
        if (prop?.channexPropertyId) resolvedPropertyId = prop.channexPropertyId;
      }

      const provider = new ChannexChannelManagerProvider({
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        propertyId: resolvedPropertyId,
      });

      const result = await processChannexBookingRevision(revisionId, provider);
      console.log(
        `[channex][webhook] revision=${revisionId} action=${result.action ?? 'n/a'} ` +
          `ok=${result.ok} acked=${result.acked}${result.error ? ` error=${result.error}` : ''}`,
      );
      return ok({ received: true, ...result });
    }

    if (body.event === 'booking_unmapped_room' || body.event === 'booking_unmapped_rate') {
      // Channex is telling us a booking arrived for a room/rate we haven't
      // mapped — surface it to staff instead of silently dropping it.
      //
      // Which staff depends on whose property it is: resolve the Channex
      // property id back to a VIORA property so the alert reaches that
      // company (and its owner) and nobody else. When it can't be resolved
      // there is no tenant to attribute it to and it is a mapping problem in
      // our own integration, so it goes to platform admins.
      const mapped = body.property_id
        ? await prisma.property
            .findFirst({
              where: { channexPropertyId: body.property_id },
              select: { id: true, companyId: true },
            })
            .catch(() => null)
        : null;
      await safeNotify(() =>
        createNotification({
          type: 'channel_booking_new',
          title: 'Channex booking on an unmapped room/rate',
          titleAr: 'حجز Channex لغرفة/سعر غير مربوط',
          message: `Channex reported a booking for a room/rate VIORA hasn't mapped yet (${body.event}). Check Channex's dashboard.`,
          messageAr: `وصل حجز من Channex لغرفة أو سعر غير مربوط بوحدة في VIORA (${body.event}). راجع لوحة Channex.`,
          actionUrl: '/settings',
          ...(mapped
            ? { audience: 'company' as const, ...propertyScope(mapped.id, mapped.companyId) }
            : { audience: 'platform' as const }),
        }),
      );
      return ok({ received: true, skipped: body.event });
    }

    // Any other event (ari, message, review, sync_error, ...) — logged above, no-op.
    return ok({ received: true, skipped: body.event });
  });
}
