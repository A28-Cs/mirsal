// VIORA — Channex multi-property management
//
//   GET  /api/channel-manager/channex/properties
//     Returns all VIORA properties with their Channex connection status.
//
//   POST /api/channel-manager/channex/properties
//     { propertyId } — creates a Channex property for the given VIORA property
//     and stores the returned channexPropertyId. It does NOT sync: «ربط» and
//     «مزامنة كاملة» are two separate buttons in the request drawer, and firing
//     a hidden background sync here raced the one the admin then pressed —
//     two concurrent runs provisioning the same units against a property that
//     is seconds old, which is how a full sync came back with every unit
//     unmapped (found live 2026-08-23).
//
//   DELETE /api/channel-manager/channex/properties
//     { propertyId } — clears channexPropertyId (disconnect). Does NOT delete
//     the property in Channex — the operator can clean that up from the Channex
//     dashboard if needed. ARI sync for that property stops immediately.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getSessionUser } from '@/lib/auth/session';
import { resolveChannexConfig } from '@/lib/settings/app-settings';
import { ensureChannexProperty } from '@/lib/channel-manager/channex-channels';

export const dynamic = 'force-dynamic';

/** GET — list all properties with Channex connection state. */
export async function GET() {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user) return fail('unauthorized', 401);

    const where =
      user.role === 'admin'
        ? {}
        : user.role === 'operator'
          ? { operatorId: user.id }
          : null;

    if (!where) return fail('forbidden', 403);

    const properties = await prisma.property.findMany({
      where,
      select: {
        id: true,
        name: true,
        nameAr: true,
        city: true,
        channexPropertyId: true,
        _count: { select: { units: true } },
      },
      orderBy: { nameAr: 'asc' },
    });

    // Derived from the configured API base URL so the "ربط OTAs" deep link
    // always points at whichever Channex environment (staging/production) is
    // actually active — a hardcoded dashboard URL would silently keep sending
    // admins to staging after a production credential switch.
    const cfg = await resolveChannexConfig();
    const dashboardUrl = channexDashboardUrl(cfg.baseUrl);

    return ok({
      dashboardUrl,
      properties: properties.map((p) => ({
        id: p.id,
        name: p.name,
        nameAr: p.nameAr,
        city: p.city,
        unitCount: p._count.units,
        channexPropertyId: p.channexPropertyId ?? null,
        connected: Boolean(p.channexPropertyId),
      })),
    });
  });
}

/** `https://staging.channex.io/api/v1` -> `https://staging.channex.io`; falls back to
 *  the production dashboard when no API URL is configured yet. */
function channexDashboardUrl(apiBaseUrl: string | null): string {
  if (!apiBaseUrl) return 'https://app.channex.io';
  try {
    return new URL(apiBaseUrl).origin;
  } catch {
    return 'https://app.channex.io';
  }
}

/** POST — connect a VIORA property to Channex. */
export async function POST(req: Request) {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user || (user.role !== 'admin' && user.role !== 'operator')) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<{ propertyId?: string }>(req);
    if (!body?.propertyId) return fail('missing propertyId', 400);

    // Fetch the VIORA property (scoped to operator's own properties).
    const property = await prisma.property.findFirst({
      where: {
        id: body.propertyId,
        ...(user.role === 'operator' ? { operatorId: user.id } : {}),
      },
    });
    if (!property) return fail('property not found', 404);

    // Already connected?
    if (property.channexPropertyId) {
      return ok({
        alreadyConnected: true,
        channexPropertyId: property.channexPropertyId,
      });
    }

    // Shared with the connection-request pipeline so both provision a Channex
    // property with identical currency/timezone/country — a second copy would
    // drift on exactly the fields that decide whether ARI pushes are accepted.
    const result = await ensureChannexProperty(property.id);
    if (!result.ok) {
      return result.error === 'channex_not_configured'
        ? fail('channex_not_configured', 503)
        : fail(`channex_error: ${result.error}`, 502);
    }

    return ok({
      connected: true,
      channexPropertyId: result.channexPropertyId,
    });
  });
}

/** DELETE — disconnect a property from Channex (clears channexPropertyId only). */
export async function DELETE(req: Request) {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user || (user.role !== 'admin' && user.role !== 'operator')) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<{ propertyId?: string }>(req);
    if (!body?.propertyId) return fail('missing propertyId', 400);

    const property = await prisma.property.findFirst({
      where: {
        id: body.propertyId,
        ...(user.role === 'operator' ? { operatorId: user.id } : {}),
      },
    });
    if (!property) return fail('property not found', 404);

    await prisma.property.update({
      where: { id: property.id },
      data: { channexPropertyId: null },
    });

    return ok({ disconnected: true });
  });
}
