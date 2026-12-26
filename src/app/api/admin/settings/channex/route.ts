// VIORA — Channex (Channel Manager) admin config (admin only)
//   GET /api/admin/settings/channex        -> current effective config (key masked)
//   PUT /api/admin/settings/channex { enabled?, baseUrl?, apiKey?, propertyId? }
//   POST /api/admin/settings/channex/test  (via ?action=test) -> live connectivity check
//
// Credentials are stored as DB overrides in `app_settings` so an admin can
// activate/rotate the real Channex integration from the dashboard without a
// redeploy. The API key is never returned in full — only a masked hint.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  resolveChannexConfig,
  setChannexConfig,
} from '@/lib/settings/app-settings';
import { ChannexChannelManagerProvider } from '@/lib/channel-manager/providers/channex';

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

function payload(cfg: Awaited<ReturnType<typeof resolveChannexConfig>>) {
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    apiKeyMask: maskKey(cfg.apiKey),
    apiKeySet: Boolean(cfg.apiKey),
    propertyId: cfg.propertyId,
    complete: cfg.complete,
    active: cfg.enabled && cfg.complete,
    source: cfg.source,
  };
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveChannexConfig();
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
      baseUrl?: string;
      apiKey?: string;
      propertyId?: string;
    }>(req);
    if (!body) return fail('invalid_input');

    // Basic validation for provided fields.
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
      try {
        void new URL(body.baseUrl.trim());
      } catch {
        return fail('invalid_base_url');
      }
    }

    const updatedBy = await updatedByName(scope.userId);
    await setChannexConfig(
      {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        // Only persist secret/url fields when a non-empty value is provided so
        // an empty submit doesn't wipe stored credentials.
        baseUrl: typeof body.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl : undefined,
        apiKey: typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey : undefined,
        propertyId: typeof body.propertyId === 'string' ? body.propertyId : undefined,
      },
      updatedBy,
    );

    const cfg = await resolveChannexConfig();
    return ok(payload(cfg));
  });
}

/** POST — validate the stored credentials against Channex (live connectivity check). */
export async function POST() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveChannexConfig();
    if (!cfg.complete || !cfg.baseUrl || !cfg.apiKey) {
      return fail('not_configured');
    }

    const provider = new ChannexChannelManagerProvider({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      propertyId: cfg.propertyId ?? undefined,
    });

    try {
      const channels = await provider.channels();
      return ok({ success: true, channelCount: channels.length, channels });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'connection_failed';
      return ok({ success: false, message });
    }
  });
}
