// VIORA — Smart Locks (TTLock) admin config (admin only)
//   GET  /api/admin/settings/ttlock   -> current effective config (secrets masked)
//   PUT  /api/admin/settings/ttlock   -> update credentials + enable toggle
//   POST /api/admin/settings/ttlock   -> live test: exchange credentials for an
//                                        OAuth token to confirm they are valid
//
// The admin enters the TTLock application (client id/secret) and the TTLock
// app-user account (username + password) that owns the locks. Values are stored
// as DB overrides in `app_settings` so the integration can be activated/rotated
// from the dashboard without a redeploy. The password is stored md5-hashed and
// secrets are never returned in full.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { resolveTtlockConfig, setTtlockConfig } from '@/lib/settings/app-settings';
import { TtlockAuth } from '@/lib/locks/providers/ttlock-auth';

export const dynamic = 'force-dynamic';

function maskSecret(v: string | null): string | null {
  if (!v) return null;
  if (v.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, Math.min(v.length - 4, 12)))}${v.slice(-4)}`;
}

async function updatedByName(userId: string): Promise<string | null> {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  } catch {
    return null;
  }
}

function payload(cfg: Awaited<ReturnType<typeof resolveTtlockConfig>>) {
  return {
    enabled: cfg.enabled,
    complete: cfg.complete,
    active: cfg.enabled && cfg.complete,
    source: cfg.source,
    apiBase: cfg.apiBase,
    clientId: cfg.clientId,
    username: cfg.username,
    clientSecretMask: maskSecret(cfg.clientSecret),
    clientSecretSet: Boolean(cfg.clientSecret),
    passwordSet: Boolean(cfg.passwordMd5),
  };
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveTtlockConfig();
    return ok(payload(cfg));
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{
      enabled?: boolean;
      clientId?: string;
      clientSecret?: string;
      username?: string;
      password?: string;
      apiBase?: string;
    }>(req);
    if (!body) return fail('invalid_input');

    // Validate apiBase (if provided) as a URL.
    if (typeof body.apiBase === 'string' && body.apiBase.trim()) {
      try {
        void new URL(body.apiBase.trim());
      } catch {
        return fail('invalid_api_base');
      }
    }

    const updatedBy = await updatedByName(scope.userId);
    await setTtlockConfig(
      {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        clientId: body.clientId,
        clientSecret: body.clientSecret,
        username: body.username,
        password: body.password,
        apiBase: body.apiBase,
      },
      updatedBy,
    );

    const cfg = await resolveTtlockConfig();
    return ok(payload(cfg));
  });
}

/** POST — live test: try to obtain a TTLock OAuth token with the stored creds. */
export async function POST() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveTtlockConfig();
    if (!cfg.complete || !cfg.config) {
      return ok({ success: false, message: 'الإعدادات غير مكتملة — أدخل جميع بيانات الاعتماد.' });
    }

    try {
      const auth = new TtlockAuth(cfg.config);
      const token = await auth.getAccessToken();
      return ok({
        success: Boolean(token),
        tokenPreview: token ? `${token.slice(0, 6)}…` : null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل الاتصال بـ TTLock';
      return ok({ success: false, message });
    }
  });
}
