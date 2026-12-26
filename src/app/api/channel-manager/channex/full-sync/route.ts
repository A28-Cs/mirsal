// VIORA — Channex full sync (PMS certification "Test Case #1: Full Sync")
//   POST /api/channel-manager/channex/full-sync
//
// Pushes 500 days of real availability (derived from live Booking rows) for
// every unit in ONE POST /availability call, and 500 days of real rates for
// every unit in ONE POST /restrictions call — exactly the shape Channex's
// certification checklist asks for. Returns the two Channex task ids, which
// are what the certification form asks to be reported.
//
// Admin/operator only. Channex recommends running a full sync at most once
// every 24h — this endpoint doesn't rate-limit that itself (it's a manual,
// deliberate action), but callers shouldn't wire it to run on a timer.

import { fail, handle, ok } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { fullSync } from '@/lib/channel-manager/channex-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (scope.role !== 'admin' && scope.role !== 'operator') return fail('forbidden', 403);

    // Optional propertyId scopes the sync to one connected property; omitting
    // it keeps the original behaviour (every mapped unit in one batch).
    const body = (await req.json().catch(() => null)) as { propertyId?: string } | null;
    const propertyId = typeof body?.propertyId === 'string' ? body.propertyId : undefined;

    const result = await fullSync(propertyId);
    // Hard failure (not configured / no units) has no availability/restrictions
    // sub-results to inspect — surface it as an error status. A partial failure
    // (one of the two calls failed) still returns 200 with per-call detail so
    // the caller can see exactly which half succeeded.
    if (!result.ok && result.unitCount === 0) return fail(result.error ?? 'full_sync_failed', 502);
    return ok(result);
  });
}
