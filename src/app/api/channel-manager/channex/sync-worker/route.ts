// VIORA — Channex ARI sync worker (cron)
//   GET/POST /api/channel-manager/channex/sync-worker?secret=...
//
// Two jobs on one tick:
//   1. drains the ARI outbox populated by enqueueAvailabilitySync/enqueueRateSync
//   2. reconciles open channel connection requests against Channex — this is
//      what turns a request «متصل» on its own once the admin finishes the
//      connection in the Channex console (or an Airbnb host approves the link).
//      Channex has no "channel created" webhook, so VIORA looks rather than
//      listens; without this tick nothing would ever flip without a human
//      pressing «تحقق الآن».
//
// Drains the outbox populated by enqueueAvailabilitySync/enqueueRateSync
// (booking create/update/cancel, unit price edits). Meant to be hit on a
// short interval by a scheduler — same secret-guarded shape as
// /api/automations/cron. Each tick batches everything currently due into at
// most one POST /availability and one POST /restrictions call, keeping VIORA
// under Channex's 10-requests/minute-per-property limit. No-ops safely
// (200, configured:false) when Channex isn't set up.
//
// Auth accepts either:
//   - `Authorization: Bearer <CRON_SECRET>` — what Vercel Cron sends
//     automatically when a CRON_SECRET env var exists (see vercel.json).
//   - `?secret=<CRON_SECRET>` query param — for manual/external-scheduler use.

import { fail, handle, ok } from '@/lib/data/api-helpers';
import { drainQueue } from '@/lib/channel-manager/channex-sync';
import { reconcileOpenRequests } from '@/lib/channel-manager/channex-channels';

export const dynamic = 'force-dynamic';
// One Channex call per property with an open request, on top of the ARI drain.
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // dev: open
  const auth = req.headers.get('authorization') || '';
  if (auth === `Bearer ${secret}`) return true;
  const url = new URL(req.url);
  return url.searchParams.get('secret') === secret;
}

async function handler(req: Request) {
  return handle(async () => {
    if (!authorized(req)) return fail('unauthorized', 401);
    const result = await drainQueue();
    // Independent of the ARI drain: a Channex outage on one must not swallow the
    // other, and neither has anything the other needs.
    const requests = await reconcileOpenRequests().catch((err: unknown) => {
      console.error('[channex] reconcileOpenRequests failed:', err);
      return null;
    });
    return ok({ ...result, requests });
  });
}

export const GET = handler;
export const POST = handler;
