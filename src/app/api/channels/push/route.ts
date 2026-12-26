import { NextRequest, NextResponse } from 'next/server';
import { isDatabaseEnabled } from '@/lib/db';
import { unitExists } from '@/lib/server-data';
import { assertUnitAccess } from '@/lib/channels/access';
import { pushUnitAvailability } from '@/lib/channels/push';
import { resolveChannelRate } from '@/lib/channels/pricing';
import { dbUpdateChannelPushStatus, dbUpdateChannelRateStatus } from '@/lib/repository';

export const dynamic = 'force-dynamic';

interface PushRequestBody {
  unitId: string;
  platform: string;
  /** When known, the outcome is recorded against this channel link. */
  linkId?: string;
  /** Push the unit's nightly rate too (Price Sync). */
  priceSync?: boolean;
  /** External listing id for API channels (Almosafer). */
  externalListingId?: string;
}

/**
 * POST /api/channels/push
 * Body: { unitId, platform, linkId? }
 *
 * Outbound (export) half of the bi-directional sync: builds VIORA's current
 * availability feed for the unit and publishes it to the external platform so
 * a stay booked in VIORA blocks the same nights externally (no double bookings).
 *
 * Pair with POST /api/channels/sync (inbound) for full two-way sync. This
 * endpoint should be called whenever a booking is created/updated/cancelled
 * for a unit that has an export/both channel link, and periodically via
 * POST /api/channels/push/all.
 *
 * AUTHORISATION: requires a session whose tenant owns `unitId` — publishing a
 * unit's occupancy (and, with priceSync, its nightly rate) to an external
 * platform is a disclosure of tenant data, not a public operation.
 */
export async function POST(req: NextRequest) {
  let body: PushRequestBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'صيغة الطلب غير صالحة' }, { status: 400 });
  }

  const { unitId, platform, linkId, priceSync, externalListingId } = body;
  if (!unitId || !platform) {
    return NextResponse.json(
      { ok: false, error: 'يجب تحديد الوحدة والمنصة' },
      { status: 400 },
    );
  }

  const access = await assertUnitAccess(unitId);
  if (!access.ok) {
    return NextResponse.json(
      { ok: false, error: access.error },
      { status: access.status ?? 403 },
    );
  }

  if (!(await unitExists(unitId))) {
    return NextResponse.json({ ok: false, error: 'الوحدة غير موجودة' }, { status: 404 });
  }

  const result = await pushUnitAvailability({
    unitId,
    platform,
    priceSync,
    externalListingId,
  });

  // Record the push outcome on the channel link (when persistence is on).
  if (linkId && isDatabaseEnabled()) {
    await dbUpdateChannelPushStatus(
      linkId,
      result.ok ? 'success' : 'error',
      result.message,
      result.exportedCount,
    ).catch(() => undefined);
    // When price sync is on and the push succeeded, record the rate pushed.
    if (priceSync && result.ok) {
      const rate = await resolveChannelRate(unitId, platform as never).catch(
        () => undefined,
      );
      if (rate) {
        await dbUpdateChannelRateStatus(linkId, rate.amount).catch(
          () => undefined,
        );
      }
    }
  }

  return NextResponse.json(
    {
      ok: result.ok,
      unitId,
      platform,
      pushedAt: new Date().toISOString(),
      exportedCount: result.exportedCount,
      delivered: result.delivered,
      message: result.message,
    },
    { status: result.ok ? 200 : 502 },
  );
}
