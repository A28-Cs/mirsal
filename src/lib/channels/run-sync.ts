import { ChannelLink } from '@/types';

/** Busy event shape returned by /api/channels/sync (and fed to the store). */
type ChannelEvent = { uid: string; start: string; end: string; summary: string };

/** The store's `importChannelEvents` action, injected so this stays UI-free. */
type ImportEvents = (
  unitId: string,
  platform: string,
  events: ChannelEvent[],
) => { imported: number; skipped: number };

/**
 * Run one channel sync for a unit's link and return the patch to write back on
 * that link (`lastSyncStatus`, `lastSyncedAt`, the human-readable summary…).
 *
 * The caller owns the state write — this helper never touches the store — so
 * the same routine can drive the channels page's per-link sync button and the
 * "مزامنة الآن" action on a booking card without either owning the other's
 * loading state.
 */
export async function runChannelSync(
  unitId: string,
  link: ChannelLink,
  importEvents: ImportEvents,
): Promise<Partial<ChannelLink>> {
  try {
    const res = await fetch('/api/channels/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // linkId lets the server record the sync outcome on the channel row
      // itself, so "آخر مزامنة" survives a page reload.
      body: JSON.stringify({
        unitId,
        platform: link.platform,
        icalUrl: link.icalUrl,
        linkId: link.id,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      return {
        lastSyncStatus: 'error',
        lastSyncMessage: data.error || 'فشل المزامنة',
        lastSyncedAt: new Date().toISOString(),
      };
    }

    // When the server persisted the sync (DB mode) it is the authority —
    // report ITS tally. Replaying the events into the local store as well
    // would double-count every stay. Only reconcile client-side in demo
    // mode, where `persisted` is null because nothing was written.
    const counts = data.persisted
      ? {
          imported: data.persisted.imported as number,
          updated: data.persisted.updated as number,
          skipped: data.persisted.skipped as number,
        }
      : { ...importEvents(unitId, link.platform, data.events), updated: 0 };

    const cancelled = data.cancelled?.processed ?? 0;
    const parts = [`${counts.imported} حجز جديد`];
    if (counts.updated) parts.push(`${counts.updated} محدّث`);
    if (cancelled) parts.push(`${cancelled} ملغى`);
    if (counts.skipped) parts.push(`تم تخطّي ${counts.skipped} (تعارض/مكرر)`);

    return {
      lastSyncStatus: 'success',
      lastSyncedAt: data.syncedAt,
      lastImportedCount: counts.imported,
      lastSyncMessage: `تمت المزامنة: ${parts.join('، ')}`,
    };
  } catch {
    return {
      lastSyncStatus: 'error',
      lastSyncMessage: 'تعذّر الاتصال بالخادم',
      lastSyncedAt: new Date().toISOString(),
    };
  }
}
