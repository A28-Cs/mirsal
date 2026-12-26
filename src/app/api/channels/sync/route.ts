import { NextRequest, NextResponse } from 'next/server';
import { isDatabaseEnabled } from '@/lib/db';
import { assertUnitAccess } from '@/lib/channels/access';
import { syncChannelFeed } from '@/lib/channels/sync-engine';
import { dbUpdateChannelSyncStatus } from '@/lib/repository';

export const dynamic = 'force-dynamic';

interface SyncRequestBody {
  unitId: string;
  platform: string;
  icalUrl: string;
  /** When the channel link is known, the outcome is recorded against it. */
  linkId?: string;
}

/**
 * POST /api/channels/sync
 * Body: { unitId, platform, icalUrl, linkId? }
 *
 * Pulls one external channel's iCal feed (server-to-server, so no browser CORS
 * issues) and applies it to the unit's calendar: new stays are imported,
 * upstream date changes are applied, disappeared UIDs are run through the
 * cancellation engine, and fresh availability is pushed back out to the
 * sibling channels.
 *
 * AUTHORISATION: requires a session whose tenant owns `unitId`. This endpoint
 * writes — and, via the cancellation engine, cancels — calendar state, so it is
 * gated exactly like /api/bookings. The feed URL additionally passes the SSRF
 * guard in lib/channels/feed-url.ts before it is fetched.
 *
 * The heavy lifting lives in lib/channels/sync-engine.ts, shared with the
 * scheduled sweep at POST /api/channels/sync/all.
 */
export async function POST(req: NextRequest) {
  let body: SyncRequestBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'صيغة الطلب غير صالحة' }, { status: 400 });
  }

  const { unitId, platform, icalUrl, linkId } = body;
  if (!unitId || !icalUrl) {
    return NextResponse.json(
      { ok: false, error: 'يجب تحديد الوحدة ورابط التقويم (iCal URL)' },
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

  const result = await syncChannelFeed({ unitId, platform, icalUrl });

  // Record the outcome on the channel link. This is what makes "آخر مزامنة" in
  // the UI reflect reality — `linkId` was previously accepted and then ignored,
  // so the manual sync button never wrote a status on either platform.
  if (linkId && isDatabaseEnabled()) {
    const message = result.ok
      ? `تمت المزامنة: ${result.persisted?.imported ?? 0} جديد` +
        `، ${result.persisted?.updated ?? 0} محدّث` +
        `، ${result.persisted?.skipped ?? 0} متجاهل`
      : result.error || 'فشل المزامنة';
    await dbUpdateChannelSyncStatus(
      linkId,
      result.ok ? 'success' : 'error',
      message,
      result.persisted?.imported ?? 0,
    ).catch(() => undefined);
  }

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status ?? 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    unitId,
    platform: platform || 'other',
    syncedAt: new Date().toISOString(),
    count: result.count,
    events: result.events,
    // Present only when DB persistence ran.
    persisted: result.persisted,
    // Cancellations detected + processed on this sweep (bi-directional).
    cancelled: result.cancelled,
    cancellationScanned: result.cancellationScanned,
  });
}
