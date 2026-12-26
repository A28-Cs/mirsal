// VIORA — outbound email admin config (admin only)
//   GET /api/admin/settings/email        -> current effective config (secrets masked)
//   PUT /api/admin/settings/email { provider?, from?, resendApiKey?, smtpHost?, smtpPort?, smtpUser?, smtpPassword?, smtpSecure? }
//   POST /api/admin/settings/email       -> sends a real test email to the requesting admin
//
// Credentials are stored as DB overrides in `app_settings` (same pattern as
// Channex/WhatsApp/TTLock) so an admin can activate/rotate the real email
// provider from the dashboard without a redeploy or server access. Secrets
// are never returned in full — only a masked hint.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  resolveEmailConfig,
  setEmailConfig,
  type EmailProviderKind,
} from '@/lib/settings/app-settings';
import { dispatchMessage } from '@/lib/messages/send';

export const dynamic = 'force-dynamic';

/** Mask a secret so the UI can show "set / not set" without leaking it. */
function maskKey(key: string | null): string | null {
  if (!key) return null;
  if (key.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, key.length - 4))}${key.slice(-4)}`;
}

async function updatedByName(userId: string): Promise<string | null> {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  } catch {
    return null;
  }
}

function payload(cfg: Awaited<ReturnType<typeof resolveEmailConfig>>) {
  return {
    provider: cfg.provider,
    from: cfg.from,
    resendApiKeyMask: maskKey(cfg.resend.apiKey),
    resendApiKeySet: Boolean(cfg.resend.apiKey),
    smtp: {
      host: cfg.smtp.host,
      port: cfg.smtp.port,
      user: cfg.smtp.user,
      passwordSet: Boolean(cfg.smtp.password),
      secure: cfg.smtp.secure,
    },
    complete: cfg.complete,
    active: cfg.complete,
    source: cfg.source,
  };
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveEmailConfig();
    return ok(payload(cfg));
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{
      provider?: EmailProviderKind;
      from?: string;
      resendApiKey?: string;
      smtpHost?: string;
      smtpPort?: number;
      smtpUser?: string;
      smtpPassword?: string;
      smtpSecure?: boolean;
    }>(req);
    if (!body) return fail('invalid_input');

    if (body.provider !== undefined && body.provider !== 'resend' && body.provider !== 'smtp') {
      return fail('invalid_provider');
    }
    if (
      body.smtpPort !== undefined &&
      (typeof body.smtpPort !== 'number' || !Number.isFinite(body.smtpPort) || body.smtpPort <= 0)
    ) {
      return fail('invalid_smtp_port');
    }

    const updatedBy = await updatedByName(scope.userId);
    await setEmailConfig(
      {
        provider: body.provider,
        from: typeof body.from === 'string' ? body.from : undefined,
        resendApiKey: typeof body.resendApiKey === 'string' ? body.resendApiKey : undefined,
        smtpHost: typeof body.smtpHost === 'string' ? body.smtpHost : undefined,
        smtpPort: body.smtpPort,
        smtpUser: typeof body.smtpUser === 'string' ? body.smtpUser : undefined,
        smtpPassword: typeof body.smtpPassword === 'string' ? body.smtpPassword : undefined,
        smtpSecure: body.smtpSecure,
      },
      updatedBy,
    );

    const cfg = await resolveEmailConfig();
    return ok(payload(cfg));
  });
}

/** POST — send a real test email to the requesting admin's own address. */
export async function POST() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const admin = await prisma.user.findUnique({
      where: { id: scope.userId },
      select: { email: true },
    });
    if (!admin?.email) return fail('admin_email_missing');

    const result = await dispatchMessage({
      channel: 'email',
      to: admin.email,
      subject: 'اختبار إعدادات البريد — VIORA',
      body:
        'هذه رسالة اختبار من نظام VIORA للتأكد من إعدادات البريد الحالية. ' +
        'إذا وصلتك هذه الرسالة فالإعدادات تعمل بشكل صحيح.',
    });

    if (!result.ok) {
      return fail(result.error || 'send_failed', 502);
    }
    return ok({ sent: true, to: admin.email });
  });
}
