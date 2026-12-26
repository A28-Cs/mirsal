// VIORA — Notify subscribers about a changelog version (admin only)
//   POST /api/changelog/notify   { version }
//     -> emails the parsed changes for `version` to every ACTIVE subscriber,
//        records a ChangelogNotification audit row, and returns the tally.
//
// The email content comes straight from CHANGELOG.md (parsed), so "what's new"
// is always whatever the developer wrote for that version.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  getVersion,
  renderVersionHtml,
  renderVersionText,
} from '@/lib/data/changelog';
import { dispatchMessage } from '@/lib/messages/send';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ version?: string }>(req);
    const version = (body?.version ?? '').trim();
    if (!version) return fail('invalid_version');

    const parsed = await getVersion(version);
    if (!parsed) return fail('version_not_found', 404);

    const subscribers = await prisma.changelogSubscriber.findMany({
      where: { active: true },
      select: { email: true },
    });
    if (subscribers.length === 0) return fail('no_subscribers');

    const subject = `جديد VIORA — الإصدار ${parsed.version}`;
    // renderVersionHtml already produces styled HTML, so wrap it in a simple
    // RTL email shell (not defaultEmailHtml, which is for plain-text bodies).
    const html = `
  <div dir="rtl" style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#2e2a24">
    <p style="margin:0 0 16px;color:#8a7248;font-weight:700;letter-spacing:1px;">VIORA</p>
    ${renderVersionHtml(parsed)}
    <p style="color:#aaa;font-size:12px;margin:24px 0 0;border-top:1px solid #eee;padding-top:12px">VIORA — منصة إدارة وتشغيل العقارات</p>
  </div>`;
    const text = renderVersionText(parsed);

    // Send sequentially; each attempt is persisted by dispatchMessage. We keep
    // the loop simple (subscriber lists are small) and tally the outcomes.
    let succeeded = 0;
    let failed = 0;
    for (const s of subscribers) {
      const r = await dispatchMessage({
        channel: 'email',
        to: s.email,
        subject,
        body: text,
        html,
      });
      if (r.ok) succeeded += 1;
      else failed += 1;
    }

    let sentBy: string | null = null;
    try {
      const u = await prisma.user.findUnique({
        where: { id: scope.userId },
        select: { name: true },
      });
      sentBy = u?.name ?? null;
    } catch {
      /* non-fatal */
    }

    const record = await prisma.changelogNotification.create({
      data: {
        version: parsed.version,
        recipients: subscribers.length,
        succeeded,
        failed,
        sentBy,
      },
    });

    return ok({ notification: record, succeeded, failed, recipients: subscribers.length });
  });
}
