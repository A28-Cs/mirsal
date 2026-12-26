// VIORA — public site-visit counter
//   POST /api/site-visits   { visitorId }
//     -> public, no auth. Fired once per browser session by SiteVisitTracker
//        (mounted in MarketingShell, so it covers every public marketing
//        page). Upserts the visitor row keyed by the client-generated id —
//        one row per unique browser, never one row per page view. The counts
//        surface on the admin dashboard via GET /api/dashboard.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

// Client ids come from crypto.randomUUID / a random fallback — anything not
// shaped like a token is rejected so the table can't be polluted with junk.
const VISITOR_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<{ visitorId?: string }>(req);
    const visitorId = (body?.visitorId ?? '').trim();
    if (!VISITOR_ID_RE.test(visitorId)) return fail('invalid_input');

    await prisma.siteVisitor.upsert({
      where: { id: visitorId },
      create: { id: visitorId },
      update: { lastSeenAt: new Date(), visitCount: { increment: 1 } },
    });

    return ok({ recorded: true });
  });
}
