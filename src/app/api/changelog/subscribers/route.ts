// VIORA — Changelog subscribers (admin only)
//   POST /api/changelog/subscribers   { email }      -> add a subscriber
//   (GET is served by the parent /api/changelog aggregate route)
//
// Emails are normalized (trimmed + lowercased) and de-duplicated by the
// unique constraint. Re-adding an existing (possibly inactive) email
// re-activates it instead of erroring.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

// Basic, pragmatic email check (the real validation is the send itself).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ email?: string }>(req);
    const email = (body?.email ?? '').trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email)) return fail('invalid_email');

    let addedBy: string | null = null;
    try {
      const u = await prisma.user.findUnique({
        where: { id: scope.userId },
        select: { name: true },
      });
      addedBy = u?.name ?? null;
    } catch {
      /* non-fatal */
    }

    // Upsert: adding an existing email re-activates it (idempotent).
    const sub = await prisma.changelogSubscriber.upsert({
      where: { email },
      create: { email, addedBy, active: true },
      update: { active: true },
    });

    return ok(sub);
  });
}
