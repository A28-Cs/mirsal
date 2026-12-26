// VIORA — WhatsApp Business admin config (admin only)
//   GET  /api/admin/settings/whatsapp   -> current effective config (secrets masked)
//   PUT  /api/admin/settings/whatsapp   -> update provider + credentials
//   POST /api/admin/settings/whatsapp   -> send a test WhatsApp message { to }
//
// The admin picks one of three WhatsApp Business providers (Meta Cloud API,
// Twilio, 360dialog) and enters its credentials. Values are stored as DB
// overrides in `app_settings` so the integration can be activated/rotated from
// the dashboard without a redeploy. Secrets are never returned in full.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  resolveWhatsAppConfig,
  setWhatsAppConfig,
  type WhatsAppProviderKind,
} from '@/lib/settings/app-settings';
import { dispatchMessage } from '@/lib/messages/send';

export const dynamic = 'force-dynamic';

function maskSecret(v: string | null): string | null {
  if (!v) return null;
  if (v.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, v.length - 4))}${v.slice(-4)}`;
}

async function updatedByName(userId: string): Promise<string | null> {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  } catch {
    return null;
  }
}

function payload(cfg: Awaited<ReturnType<typeof resolveWhatsAppConfig>>) {
  return {
    enabled: cfg.enabled,
    provider: cfg.provider,
    complete: cfg.complete,
    active: cfg.enabled && cfg.complete,
    source: cfg.source,
    meta: {
      phoneNumberId: cfg.meta.phoneNumberId,
      accessTokenMask: maskSecret(cfg.meta.accessToken),
      accessTokenSet: Boolean(cfg.meta.accessToken),
    },
    twilio: {
      accountSid: cfg.twilio.accountSid,
      authTokenMask: maskSecret(cfg.twilio.authToken),
      authTokenSet: Boolean(cfg.twilio.authToken),
      fromNumber: cfg.twilio.fromNumber,
    },
    dialog360: {
      apiKeyMask: maskSecret(cfg.dialog360.apiKey),
      apiKeySet: Boolean(cfg.dialog360.apiKey),
    },
    waslatech: {
      deviceId: cfg.waslatech.deviceId,
      deviceTokenMask: maskSecret(cfg.waslatech.deviceToken),
      deviceTokenSet: Boolean(cfg.waslatech.deviceToken),
    },
  };
}

function isProvider(v: unknown): v is WhatsAppProviderKind {
  return v === 'meta_cloud' || v === 'twilio' || v === 'dialog360' || v === 'waslatech';
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveWhatsAppConfig();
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
      provider?: string;
      metaPhoneNumberId?: string;
      metaAccessToken?: string;
      twilioAccountSid?: string;
      twilioAuthToken?: string;
      twilioFromNumber?: string;
      dialog360ApiKey?: string;
      waslatechDeviceId?: string;
      waslatechDeviceToken?: string;
    }>(req);
    if (!body) return fail('invalid_input');

    if (body.provider !== undefined && !isProvider(body.provider)) {
      return fail('invalid_provider');
    }

    const updatedBy = await updatedByName(scope.userId);
    await setWhatsAppConfig(
      {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        provider: isProvider(body.provider) ? body.provider : undefined,
        metaPhoneNumberId: body.metaPhoneNumberId,
        metaAccessToken: body.metaAccessToken,
        twilioAccountSid: body.twilioAccountSid,
        twilioAuthToken: body.twilioAuthToken,
        twilioFromNumber: body.twilioFromNumber,
        dialog360ApiKey: body.dialog360ApiKey,
        waslatechDeviceId: body.waslatechDeviceId,
        waslatechDeviceToken: body.waslatechDeviceToken,
      },
      updatedBy,
    );

    const cfg = await resolveWhatsAppConfig();
    return ok(payload(cfg));
  });
}

/** POST { to } — send a test WhatsApp message through the active provider. */
export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ to?: string }>(req);
    if (!body?.to?.trim()) return fail('missing_recipient');

    const cfg = await resolveWhatsAppConfig();
    if (!cfg.enabled || !cfg.complete || !cfg.provider) {
      return fail('not_configured');
    }

    const res = await dispatchMessage({
      channel: 'whatsapp',
      to: body.to.trim(),
      body: 'رسالة اختبار من VIORA للتأكد من تكامل واتساب. ✅',
    });

    return ok({
      success: res.ok,
      providerId: res.providerId ?? null,
      error: res.error ?? null,
    });
  });
}
