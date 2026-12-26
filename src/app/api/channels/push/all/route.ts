import { NextRequest, NextResponse } from 'next/server';
import { isDatabaseEnabled } from '@/lib/db';
import { assertCronAuth } from '@/lib/channels/access';
import { pushUnitAvailability } from '@/lib/channels/push';
import { dbGetPushableChannelLinks, dbUpdateChannelPushStatus } from '@/lib/repository';

export const dynamic = 'force-dynamic';

/**
 * POST /api/channels/push/all
 *
 * Sweeps every enabled channel link whose direction includes an outbound push
 * (export / both) and publishes VIORA's current availability feed to each
 * external platform. This is the outbound counterpart of
 * POST /api/channels/sync/all and completes the bi-directional loop.
 *
 * Designed to be called periodically by a scheduler (Vercel Cron / Cloudflare
 * Cron Trigger / GitHub Actions). Machine-only:
 *   Authorization: Bearer <CRON_SECRET>
 * CRON_SECRET is mandatory whenever the database is enabled — an unset secret
 * previously left this sweep open to the internet.
 */
export async function POST(req: NextRequest) {
  const auth = assertCronAuth(req.headers.get('authorization'));
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status ?? 401 },
    );
  }

  if (!isDatabaseEnabled()) {
    return NextResponse.json(
      { ok: false, error: 'قاعدة البيانات غير مفعّلة (USE_DATABASE=true مطلوب)' },
      { status: 503 },
    );
  }

  const links = await dbGetPushableChannelLinks();
  const results: Array<{
    linkId: string;
    unitId: string;
    platform: string;
    ok: boolean;
    exportedCount?: number;
    delivered?: boolean;
    error?: string;
  }> = [];

  for (const link of links) {
    try {
      const r = await pushUnitAvailability({ unitId: link.unitId, platform: link.platform });
      await dbUpdateChannelPushStatus(
        link.id,
        r.ok ? 'success' : 'error',
        r.message,
        r.exportedCount,
      );
      results.push({
        linkId: link.id,
        unitId: link.unitId,
        platform: link.platform,
        ok: r.ok,
        exportedCount: r.exportedCount,
        delivered: r.delivered,
        ...(r.ok ? {} : { error: r.message }),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل النشر';
      await dbUpdateChannelPushStatus(link.id, 'error', message, 0).catch(() => undefined);
      results.push({
        linkId: link.id,
        unitId: link.unitId,
        platform: link.platform,
        ok: false,
        error: message,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    pushedAt: new Date().toISOString(),
    total: links.length,
    results,
  });
}
