// VIORA — payment gateway admin config (admin only)
//   GET  /api/admin/settings/payments   -> current effective config (key masked)
//   PUT  /api/admin/settings/payments   { enabled?, provider?, tapSecretKey?,
//                                         tapMode?, tapApiBase?, tapMerchantId?,
//                                         reset? }
//   POST /api/admin/settings/payments   -> read-only connectivity probe
//
// Same pattern as the email/channex/ttlock routes: credentials live as DB
// overrides in `app_settings` (the secret key encrypted at rest, see
// secret-box.ts) so an admin can activate or rotate the live gateway from the
// dashboard without a redeploy or server access. The secret key is never
// returned in full — only a masked hint plus a `set` boolean.
//
// NOTE: TAP_WEBHOOK_VERIFY is deliberately absent from this route and has no
// DB key. A dashboard control that disables webhook signature verification is
// effectively a "mark any payment as paid" button — it stays env-only.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  resolvePaymentConfig,
  setPaymentConfig,
  type PaymentProviderKind,
  type TapLinkMode,
} from '@/lib/settings/app-settings';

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

function payload(cfg: Awaited<ReturnType<typeof resolvePaymentConfig>>) {
  return {
    enabled: cfg.enabled,
    provider: cfg.provider,
    tap: {
      secretKeyMask: maskKey(cfg.tap.secretKey),
      secretKeySet: Boolean(cfg.tap.secretKey),
      mode: cfg.tap.mode,
      apiBase: cfg.tap.apiBase,
      merchantId: cfg.tap.merchantId,
    },
    complete: cfg.complete,
    /** The gateway actually handles new payments only when enabled AND complete. */
    active: cfg.enabled && cfg.complete,
    /** true when an sk_live_* key is configured — REAL charges. */
    liveKey: cfg.liveKey,
    source: cfg.source,
  };
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolvePaymentConfig();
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
      provider?: PaymentProviderKind;
      tapSecretKey?: string;
      tapMode?: TapLinkMode;
      tapApiBase?: string;
      tapMerchantId?: string;
      reset?: string[];
    }>(req);
    if (!body) return fail('invalid_input');

    if (body.provider !== undefined && body.provider !== 'tap') {
      return fail('invalid_provider');
    }
    if (body.tapMode !== undefined && body.tapMode !== 'charge' && body.tapMode !== 'invoice') {
      return fail('invalid_tap_mode');
    }

    const updatedBy = await updatedByName(scope.userId);
    await setPaymentConfig(
      {
        enabled: body.enabled,
        provider: body.provider,
        tapSecretKey: typeof body.tapSecretKey === 'string' ? body.tapSecretKey : undefined,
        tapMode: body.tapMode,
        tapApiBase: typeof body.tapApiBase === 'string' ? body.tapApiBase : undefined,
        tapMerchantId: typeof body.tapMerchantId === 'string' ? body.tapMerchantId : undefined,
        reset: Array.isArray(body.reset)
          ? (body.reset.filter((r) =>
              ['enabled', 'provider', 'tapSecretKey', 'tapMode', 'tapApiBase', 'tapMerchantId'].includes(r),
            ) as Parameters<typeof setPaymentConfig>[0]['reset'])
          : undefined,
      },
      updatedBy,
    );

    const cfg = await resolvePaymentConfig();
    return ok(payload(cfg));
  });
}

/**
 * POST — verify the stored credentials against Tap.
 *
 * Deliberately a READ-ONLY probe (`POST /charges/list`, limit 1): it proves
 * the secret key authenticates without creating a charge. A "test payment"
 * button that actually charges money is not a test button.
 *
 * NOTE: Tap has no `GET /charges` (list) route — listing is `POST
 * /charges/list` with a JSON body (see
 * https://developers.tap.company/reference/list-all-charges). An earlier
 * version of this probe called `GET /charges?limit=1`, which Tap doesn't
 * recognize as a resource at all and answers with `404 2102 Request not
 * found` regardless of whether the key is valid — misdiagnosed as a bad
 * key/merchant-account problem more than once. Don't revert to GET.
 */
export async function POST() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolvePaymentConfig();
    if (!cfg.complete || !cfg.tap.secretKey) return fail('not_configured', 400);

    try {
      const res = await fetch(`${cfg.tap.apiBase}/charges/list`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.tap.secretKey}`,
          'Content-Type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ limit: 1 }),
      });
      if (res.ok) {
        return ok({ verified: true, liveKey: cfg.liveKey });
      }
      const payload = (await res.json().catch(() => null)) as
        | { errors?: Array<{ code?: string; description?: string }> }
        | null;
      const detail = payload?.errors?.[0];
      const detailText = detail
        ? `${detail.code ?? 'error'}: ${(detail.description ?? '').trim()}`.slice(0, 200)
        : undefined;
      if (res.status === 401 || res.status === 403) {
        return fail(
          detailText ? `invalid_credentials (${detailText})` : 'invalid_credentials',
          502,
        );
      }
      // Surface Tap's actual error body (code + description) instead of the
      // bare status code — a 404 in particular is ambiguous (wrong API base,
      // unsupported endpoint for this key's scope, etc.) without it.
      return fail(detailText ? `tap_error_${res.status}: ${detailText}` : `tap_error_${res.status}`, 502);
    } catch (err) {
      console.error('[payments] Tap connectivity probe failed:', err);
      return fail('connection_failed', 502);
    }
  });
}
