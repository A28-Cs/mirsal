import { NextRequest, NextResponse } from 'next/server';
import { isDatabaseEnabled } from '@/lib/db';
import { assertCronAuth } from '@/lib/channels/access';
import { syncChannelFeed } from '@/lib/channels/sync-engine';
import { dbGetAllEnabledChannelLinks, dbUpdateChannelSyncStatus } from '@/lib/repository';

export const dynamic = 'force-dynamic';

/**
 * How many links to sync concurrently. Each link can block for up to the feed
 * timeout, so a sequential sweep of a few dozen links blew past the serverless
 * max duration. A small pool keeps the wall-clock bounded without hammering
 * any single OTA.
 */
const CONCURRENCY = 6;

/** Stop starting new links once the sweep has been running this long. */
const SWEEP_BUDGET_MS = 60_000;

interface LinkResult {
  linkId: string;
  unitId: string;
  platform: string;
  ok: boolean;
  imported?: number;
  updated?: number;
  skipped?: number;
  cancelled?: number;
  error?: string;
}

/**
 * POST /api/channels/sync/all
 *
 * Sweeps every enabled channel link with an INBOUND direction (import / both),
 * pulls its iCal feed and applies it through the shared sync engine — the same
 * code path as the per-unit route, so new stays, upstream date changes and
 * cancellations are all handled here too. (This route previously carried its
 * own copy of the import loop that omitted cancellation detection entirely,
 * meaning the production cron path never processed a cancellation.)
 *
 * Machine-only. Requires:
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

  const links = await dbGetAllEnabledChannelLinks();
  const results: LinkResult[] = [];
  const startedAt = Date.now();
  let deferred = 0;
  let cursor = 0;

  async function syncOne(link: (typeof links)[number]): Promise<LinkResult> {
    const base = { linkId: link.id, unitId: link.unitId, platform: link.platform };
    try {
      const r = await syncChannelFeed({
        unitId: link.unitId,
        platform: link.platform,
        icalUrl: link.icalUrl,
      });

      if (!r.ok) {
        await dbUpdateChannelSyncStatus(
          link.id,
          'error',
          r.error ?? 'فشل المزامنة',
          0,
        ).catch(() => undefined);
        return { ...base, ok: false, error: r.error };
      }

      const imported = r.persisted?.imported ?? 0;
      const updated = r.persisted?.updated ?? 0;
      const skipped = r.persisted?.skipped ?? 0;
      const cancelled = r.cancelled?.processed ?? 0;

      await dbUpdateChannelSyncStatus(
        link.id,
        'success',
        `تمت المزامنة: ${imported} جديد، ${updated} محدّث، ${skipped} متجاهل` +
          (cancelled ? `، ${cancelled} ملغى` : ''),
        imported,
      ).catch(() => undefined);

      return { ...base, ok: true, imported, updated, skipped, cancelled };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل المزامنة';
      await dbUpdateChannelSyncStatus(link.id, 'error', message, 0).catch(() => undefined);
      return { ...base, ok: false, error: message };
    }
  }

  // Bounded-concurrency worker pool over the link list.
  async function worker(): Promise<void> {
    for (;;) {
      if (Date.now() - startedAt > SWEEP_BUDGET_MS) {
        // Leave the remainder for the next tick rather than being killed
        // mid-write by the platform's max-duration limit.
        deferred += links.length - cursor;
        cursor = links.length;
        return;
      }
      const i = cursor++;
      if (i >= links.length) return;
      results.push(await syncOne(links[i]));
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, links.length) }, () => worker()),
  );

  return NextResponse.json({
    ok: true,
    syncedAt: new Date().toISOString(),
    total: links.length,
    processed: results.length,
    // > 0 means the sweep ran out of budget; the scheduler's next tick resumes.
    deferred,
    results,
  });
}
