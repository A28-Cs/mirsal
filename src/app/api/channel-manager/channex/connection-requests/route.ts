// VIORA — Channel connection requests collection API
//
//   GET  /api/channel-manager/channex/connection-requests[?status=&propertyId=]
//     Admin: every request across the platform (the /channels console).
//     Operator: only their own company's (drives the property-card button state).
//
//   POST /api/channel-manager/channex/connection-requests
//     { propertyId, channelCode, settings } — an operating company asks for one
//     of its properties to be distributed on one OTA.
//
// Why a request instead of the operator just connecting: the Channex account is
// VIORA's, and the client must never be given access to it — but only the client
// holds the OTA identifier Channex needs. See lib/channel-manager/
// channex-channels.ts for the full reasoning and the fulfilment pipeline.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { mapChannelConnectionRequest } from '@/lib/data/mappers';
import {
  findAdapter,
  maskSettings,
  sealSettings,
  secretKeysOf,
} from '@/lib/channel-manager/channex-channels';
import {
  safeNotify,
  createNotification,
  channelRequestSubmittedNotification,
} from '@/lib/notifications/create';
import type { ChannelRequestStatus } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Statuses that still occupy the (property, platform) slot. A rejected, failed
 * or cancelled request must NOT block a fresh attempt — which is exactly why the
 * schema carries an ordinary index here and the guard lives in code.
 */
export const LIVE_STATUSES: ChannelRequestStatus[] = [
  'pending',
  'awaiting_link',
  'link_sent',
  'in_progress',
  'connected',
];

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

/** GET — the request list, scoped to whoever is asking. */
export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const status = url.searchParams.get('status');
    const propertyId = url.searchParams.get('propertyId');

    let where: Record<string, unknown>;
    if (scope.isAdmin) {
      where = {};
    } else if (scope.role === 'operator' && scope.companyId) {
      // Tenant key, not `requestedById`: any of the company's staff must see
      // what a colleague submitted, otherwise two people request the same thing.
      where = { companyId: scope.companyId };
    } else {
      return ok([]);
    }
    if (status) where = { ...where, status };
    if (propertyId) where = { ...where, propertyId };

    const rows = await prisma.channelConnectionRequest.findMany({
      where,
      include: REQUEST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    // Company names for the admin console's "who asked" column.
    const companyIds = [...new Set(rows.map((r) => r.companyId).filter((id): id is string => !!id))];
    const companies = companyIds.length
      ? await prisma.company.findMany({
          where: { id: { in: companyIds } },
          select: { id: true, name: true },
        })
      : [];
    const companyName = new Map(companies.map((c) => [c.id, c.name]));

    return ok(
      rows.map((r) =>
        mapChannelConnectionRequest(r, {
          ...maskSettings(r.settings, r.secretKeys),
          companyName: r.companyId ? companyName.get(r.companyId) : undefined,
        }),
      ),
    );
  });
}

/** POST — submit a connection request for one property + one platform. */
export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && scope.role !== 'operator') return fail('forbidden', 403);

    const body = await parseBody<{
      propertyId?: string;
      channelCode?: string;
      settings?: Record<string, unknown>;
    }>(req);
    if (!body?.propertyId || !body.channelCode) return fail('invalid_input');

    // The property must be one the caller actually operates. Admins may submit
    // on a company's behalf (support case), so they aren't narrowed here.
    const property = await prisma.property.findFirst({
      where: {
        id: body.propertyId,
        ...(scope.isAdmin ? {} : { OR: [{ companyId: scope.companyId }, { operatorId: scope.userId }] }),
      },
      select: { id: true, name: true, nameAr: true, companyId: true },
    });
    if (!property) return fail('property_not_found', 404);

    const adapter = await findAdapter(body.channelCode);
    if (!adapter) return fail('unknown_channel', 400);

    // One live request per (property, platform). Blocking on `connected` too is
    // deliberate: a second connection for the same OTA would double-book.
    const existing = await prisma.channelConnectionRequest.findFirst({
      where: {
        propertyId: property.id,
        channelCode: adapter.code,
        status: { in: LIVE_STATUSES },
      },
      select: { id: true, status: true },
    });
    if (existing) {
      return fail('request_already_open', 409, {
        details: { requestId: existing.id, status: existing.status },
      });
    }

    // Validate what the operator typed against what Channex says this platform
    // needs — an incomplete submission would otherwise fail hours later, in the
    // admin's hands, with no way back to the person who could fix it.
    //
    // Mirrors the client's rules deliberately (a client check is a courtesy,
    // not a control): `hidden` params are Channex's own (Airbnb's OAuth `code`),
    // and a conditionally-hidden one (an email behind a notifications toggle)
    // isn't missing when the condition says not to show it.
    const raw = body.settings ?? {};
    const settings: Record<string, string> = {};
    const value = (key: string): string => {
      const v = raw[key];
      return typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
    };
    const visible = (param: (typeof adapter.params)[number]): boolean => {
      if (param.hidden) return false;
      if (!param.hideWhen) return true;
      const current = value(param.hideWhen.field) || influencerDefault(param.hideWhen.field);
      return current !== param.hideWhen.equals;
    };
    function influencerDefault(key: string): string {
      const p = adapter!.params.find((x) => x.key === key);
      return p?.default ?? '';
    }

    const missing: string[] = [];
    for (const param of adapter.params) {
      if (param.hidden) continue;
      const asString = value(param.key);
      if (!asString) {
        if (param.required && visible(param)) missing.push(param.key);
        continue;
      }
      settings[param.key] = asString;
    }
    if (missing.length) return fail('missing_required_fields', 400, { details: { missing } });

    const secretKeys = secretKeysOf(adapter).filter((k) => k in settings);

    const created = await prisma.channelConnectionRequest.create({
      data: {
        // An OAuth platform has nothing to review yet — it waits on a link
        // being generated, which is a different admin action entirely.
        status: adapter.oauth ? 'awaiting_link' : 'pending',
        channelCode: adapter.code,
        channelTitle: adapter.title,
        oauth: adapter.oauth,
        settings: sealSettings(settings, secretKeys),
        secretKeys,
        propertyId: property.id,
        companyId: property.companyId ?? scope.companyId,
        requestedById: scope.userId,
      },
      include: REQUEST_INCLUDE,
    });

    const company = created.companyId
      ? await prisma.company.findUnique({
          where: { id: created.companyId },
          select: { name: true },
        })
      : null;

    await safeNotify(() =>
      createNotification(
        channelRequestSubmittedNotification({
          companyName: company?.name ?? 'شركة تشغيل',
          propertyName: property.nameAr || property.name,
          channelTitle: adapter.title,
          oauth: adapter.oauth,
        }),
      ),
    );

    return ok(
      mapChannelConnectionRequest(created, {
        ...maskSettings(created.settings, created.secretKeys),
        companyName: company?.name,
      }),
      { status: 201 },
    );
  });
}
