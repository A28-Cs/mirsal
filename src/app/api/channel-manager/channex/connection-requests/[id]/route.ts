// VIORA — Channel connection request review API
//
//   GET   /api/channel-manager/channex/connection-requests/[id]
//   PATCH /api/channel-manager/channex/connection-requests/[id] { action, ... }
//
// Admin actions (the /channels console):
//   set_link       paste the connection link minted in the Channex console, so
//                  the client can approve it from their own OTA account
//   mark_connected paste the id of a channel created by hand in Channex
//   check          ask Channex whether that channel exists yet, and flip the
//                  request to «متصل» if it does
//   reject         decline, with a reason the requester actually sees
//
// Operator action:
//   cancel         withdraw a request that hasn't been fulfilled yet
//
// There is deliberately NO "execute" here any more. VIORA does not create or
// activate channels through the Channex API — the admin does that in the Channex
// console and this route only records the outcome or detects it. See the module
// header of lib/channel-manager/channex-channels.ts for why.

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { mapChannelConnectionRequest } from '@/lib/data/mappers';
import {
  detectChannelForRequest,
  maskSettings,
} from '@/lib/channel-manager/channex-channels';
import {
  safeNotify,
  createNotification,
  channelRequestLinkReadyNotification,
  channelRequestConnectedNotification,
  channelRequestRejectedNotification,
} from '@/lib/notifications/create';

export const dynamic = 'force-dynamic';
// `check` reaches out to Channex; the default serverless timeout is tight for a
// call that has to wait on someone else's API.
export const maxDuration = 30;

const REQUEST_INCLUDE = {
  property: {
    select: {
      nameAr: true,
      name: true,
      channexPropertyId: true,
      _count: { select: { units: true } },
    },
  },
  requestedBy: { select: { name: true } },
  reviewedBy: { select: { name: true } },
} as const;

/** Statuses an admin can still act on — everything else is terminal. */
const ACTIONABLE = new Set(['pending', 'awaiting_link', 'link_sent', 'in_progress', 'failed']);

/**
 * Return the request as it now stands.
 *
 * `failed` deliberately answers 502, not 200: the action did not do what it
 * said. The body still carries the full request so the drawer can show exactly
 * what Channex said — an error status with no detail would send the admin back
 * to the Channex console blind.
 */
async function respond(id: string, extra?: { failedStatus?: number }) {
  const row = await prisma.channelConnectionRequest.findUnique({
    where: { id },
    include: REQUEST_INCLUDE,
  });
  if (!row) return fail('not_found', 404);
  const company = row.companyId
    ? await prisma.company.findUnique({ where: { id: row.companyId }, select: { name: true } })
    : null;
  const payload = {
    request: mapChannelConnectionRequest(row, {
      ...maskSettings(row.settings, row.secretKeys),
      companyName: company?.name,
    }),
  };
  if (row.status === 'failed' && extra?.failedStatus) {
    return NextResponse.json(
      { ok: false, error: row.error ?? 'channex_action_failed', data: payload },
      { status: extra.failedStatus },
    );
  }
  return ok(payload);
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    const { id } = await ctx.params;

    const row = await prisma.channelConnectionRequest.findUnique({ where: { id } });
    if (!row) return fail('not_found', 404);
    // A missing row and a row belonging to another tenant look identical from
    // outside — no cross-company existence probing.
    if (!scope.isAdmin && row.companyId !== scope.companyId) return fail('not_found', 404);

    return respond(id);
  });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    const { id } = await ctx.params;

    const body = await parseBody<{
      action?: string;
      adminNote?: string;
      authUrl?: string;
      channexChannelId?: string;
    }>(req);
    if (!body?.action) return fail('invalid_input');

    const row = await prisma.channelConnectionRequest.findUnique({
      where: { id },
      include: { property: { select: { name: true, nameAr: true } } },
    });
    if (!row) return fail('not_found', 404);
    if (!scope.isAdmin && row.companyId !== scope.companyId) return fail('not_found', 404);

    const propertyName = row.property.nameAr || row.property.name;

    // ---- operator action ----------------------------------------------------
    if (body.action === 'cancel') {
      // The requesting side may withdraw; an admin may also cancel on their
      // behalf (support case). Nobody may cancel something already connected.
      if (!ACTIONABLE.has(row.status)) return fail('request_not_actionable', 409);
      await prisma.channelConnectionRequest.update({
        where: { id },
        data: { status: 'cancelled', reviewedById: scope.userId, reviewedAt: new Date() },
      });
      return respond(id);
    }

    // ---- admin actions ------------------------------------------------------
    if (!scope.isAdmin) return fail('forbidden', 403);
    if (!ACTIONABLE.has(row.status)) return fail('request_not_actionable', 409);

    switch (body.action) {
      case 'check': {
        // The manual flow's "did it work?" button. Same detection the cron runs,
        // on demand, so an admin who just finished in Channex doesn't have to
        // wait for the next sweep to see «متصل».
        const result = await detectChannelForRequest(id);
        if (!result.ok) {
          return fail(result.error ?? 'channex_unreachable', 502);
        }
        return respond(id);
      }

      case 'set_link': {
        // The Airbnb-shaped path in full: the admin mints the connection link in
        // the Channex console and pastes it here, and the client opens it and
        // approves from their own account. VIORA holds no token for it — the
        // redirect goes back to Channex, not to us — so the request completes by
        // detection (`check` / the cron sweep), not by a callback.
        const authUrl = body.authUrl?.trim();
        if (!authUrl) return fail('invalid_input');
        try {
          const parsed = new URL(authUrl);
          if (!['http:', 'https:'].includes(parsed.protocol)) return fail('invalid_url');
        } catch {
          return fail('invalid_url');
        }
        await prisma.channelConnectionRequest.update({
          where: { id },
          data: {
            status: 'link_sent',
            authUrl,
            authUrlExpiresAt: null,
            error: null,
            reviewedById: scope.userId,
          },
        });
        await safeNotify(() =>
          createNotification(
            channelRequestLinkReadyNotification({
              userId: row.requestedById,
              propertyName,
              channelTitle: row.channelTitle,
            }),
          ),
        );
        return respond(id);
      }

      case 'mark_connected': {
        // The admin's override for a channel `check` can't see — a connection
        // Channex reports under a different property, or one they want marked
        // live before activating it.
        const channelId = body.channexChannelId?.trim();
        if (!channelId) return fail('invalid_input');
        await prisma.channelConnectionRequest.update({
          where: { id },
          data: {
            status: 'connected',
            channexChannelId: channelId,
            error: null,
            adminNote: body.adminNote?.trim() || row.adminNote,
            reviewedById: scope.userId,
            reviewedAt: new Date(),
          },
        });
        await safeNotify(() =>
          createNotification(
            channelRequestConnectedNotification({
              userId: row.requestedById,
              propertyName,
              channelTitle: row.channelTitle,
            }),
          ),
        );
        return respond(id);
      }

      case 'reject': {
        // A reason is mandatory: a bare rejection leaves the operator with no
        // idea whether to fix a hotel id or give up on the platform.
        const reason = body.adminNote?.trim();
        if (!reason) return fail('reason_required', 400);
        await prisma.channelConnectionRequest.update({
          where: { id },
          data: {
            status: 'rejected',
            adminNote: reason,
            reviewedById: scope.userId,
            reviewedAt: new Date(),
          },
        });
        await safeNotify(() =>
          createNotification(
            channelRequestRejectedNotification({
              userId: row.requestedById,
              propertyName,
              channelTitle: row.channelTitle,
              reason,
            }),
          ),
        );
        return respond(id);
      }

      default:
        return fail('unknown_action', 400);
    }
  });
}
