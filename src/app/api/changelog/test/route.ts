// VIORA — Changelog email test (admin only)
//   POST /api/changelog/test   { email }
//     -> sends a small test email to `email` using the active email provider,
//        so the admin can confirm SMTP is configured correctly before
//        notifying real subscribers.
//
// Uses dispatchMessage so the attempt is also recorded in the messages audit
// trail, exactly like a real notification.

import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { dispatchMessage } from '@/lib/messages/send';
import { messageProviderStatus } from '@/lib/messages/provider';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ email?: string }>(req);
    const email = (body?.email ?? '').trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email)) return fail('invalid_email');

    const subject = 'اختبار إشعارات التحديثات — VIORA';
    const result = await dispatchMessage({
      channel: 'email',
      to: email,
      subject,
      body:
        'هذه رسالة اختبار من نظام VIORA للتأكد من إعدادات البريد. ' +
        'إذا وصلتك هذه الرسالة فالإعدادات تعمل بشكل صحيح.',
    });

    const provider = (await messageProviderStatus()).email;
    if (!result.ok) {
      return fail(result.error || 'send_failed', 502);
    }
    return ok({ sent: true, provider });
  });
}
