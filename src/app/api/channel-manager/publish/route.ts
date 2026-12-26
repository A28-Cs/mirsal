// VIORA — Channel Manager publish
//   POST /api/channel-manager/publish
//   Body: { unitId, platforms: ChannelPlatform[] }
//
// Builds the listing content from the unit + its property and pushes it to each
// requested platform via the active aggregator provider (mock or channex). The
// result of each push is persisted to ChannelManagerListing so the UI reflects
// the live publish state. Tenant-scoped: operators may only publish their own
// units.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, relationPropertyWhere, mergeWhere } from '@/lib/auth/scope';
import { resolveChannelManagerProvider } from '@/lib/channel-manager/provider';
import type { ListingContent } from '@/lib/channel-manager/types';
import type { ChannelPlatform } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_PLATFORMS: ChannelPlatform[] = [
  'airbnb',
  'booking_com',
  'agoda',
  'expedia',
  'vrbo',
  'other',
];

interface PublishBody {
  unitId?: string;
  platforms?: ChannelPlatform[];
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (scope.role !== 'admin' && scope.role !== 'operator') return fail('forbidden', 403);

    const body = await parseBody<PublishBody>(req);
    const unitId = body?.unitId;
    const platforms = (body?.platforms ?? []).filter((p) => VALID_PLATFORMS.includes(p));
    if (!unitId) return fail('missing_unitId');
    if (platforms.length === 0) return fail('no_platforms');

    // Load the unit + property within the caller's tenant scope.
    const unit = await prisma.unit.findFirst({
      where: mergeWhere({ id: unitId }, relationPropertyWhere(scope)),
      include: { property: true },
    });
    if (!unit) return fail('unit_not_found', 404);

    // Derive a public iCal availability URL from the request origin.
    const origin = new URL(req.url).origin;
    const icalUrl = `${origin}/api/ical/${unit.id}`;

    const content: ListingContent = {
      unitId: unit.id,
      title: `${unit.property.nameAr || unit.property.name} - ${unit.unitNumber}`,
      description:
        `${unit.property.nameAr || unit.property.name} — ${unit.bedrooms} غرف، ` +
        `${unit.bathrooms} حمام، ${unit.property.city}.`,
      city: unit.property.city,
      address: unit.property.address,
      bedrooms: unit.bedrooms,
      bathrooms: unit.bathrooms,
      ratePerNight: unit.pricePerNight,
      images: unit.images ?? [],
      icalUrl,
    };

    const provider = await resolveChannelManagerProvider();
    const results: {
      platform: ChannelPlatform;
      status: string;
      externalId?: string | null;
      externalUrl?: string | null;
      error?: string;
    }[] = [];

    for (const platform of platforms) {
      // Reuse an existing listing's externalId for updates.
      const existing = await prisma.channelManagerListing.findUnique({
        where: { unitId_platform: { unitId: unit.id, platform } },
      });

      const res = await provider.publish({
        platform,
        content,
        externalId: existing?.externalId ?? undefined,
      });

      const status = res.ok ? (res.pending ? 'pending' : 'published') : 'error';

      await prisma.channelManagerListing.upsert({
        where: { unitId_platform: { unitId: unit.id, platform } },
        update: {
          status,
          externalId: res.externalId ?? existing?.externalId ?? null,
          externalUrl: res.externalUrl ?? existing?.externalUrl ?? null,
          rate: unit.pricePerNight,
          provider: provider.name,
          lastPushedAt: new Date(),
          lastPushStatus: res.ok ? 'success' : 'error',
          lastPushMessage: res.error ?? null,
        },
        create: {
          unitId: unit.id,
          platform,
          status,
          externalId: res.externalId ?? null,
          externalUrl: res.externalUrl ?? null,
          rate: unit.pricePerNight,
          provider: provider.name,
          lastPushedAt: new Date(),
          lastPushStatus: res.ok ? 'success' : 'error',
          lastPushMessage: res.error ?? null,
        },
      });

      results.push({
        platform,
        status,
        externalId: res.externalId ?? null,
        externalUrl: res.externalUrl ?? null,
        error: res.error,
      });
    }

    return ok({
      unitId: unit.id,
      provider: provider.name,
      live: provider.live,
      results,
    });
  });
}
