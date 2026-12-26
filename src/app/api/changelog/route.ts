// VIORA — Changelog API (admin only)
//   GET /api/changelog
//     -> { versions, subscribers, notifications, email }
//        versions      : parsed from CHANGELOG.md (what's new per version)
//        subscribers   : the saved notification recipients
//        notifications : recent send history (audit)
//        email         : active email provider status (so the UI knows if
//                        sending is live or mock)
//
// All data here is admin-only — the changelog content is internal dev notes.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { getChangelogVersions } from '@/lib/data/changelog';
import { messageProviderStatus } from '@/lib/messages/provider';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const [versions, subscribers, notifications, status] = await Promise.all([
      getChangelogVersions(),
      prisma.changelogSubscriber.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.changelogNotification.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      messageProviderStatus(),
    ]);

    return ok({
      versions,
      subscribers,
      notifications,
      email: status.email,
    });
  });
}
