// VIORA — deployment version probe (public, side-effect free)
//   GET /api/health                     -> { ok, version, builtAt }
//   GET /api/health?secret=$CRON_SECRET -> adds { commit, nodeEnv, messages }
//
// Built to answer one question from the outside, without an admin login:
// "which build is this deployment actually running, and is outbound email
// really live?" We hit exactly this blind spot on 2026-08-08 — vioraops.vip
// was silently 6 commits behind (missing the whole app_settings/email work)
// and the only way to notice was fingerprinting which admin routes 403'd
// with `no_permission_entry` vs 401'd. This route makes that a single curl.
//
// `commit`/`messages` (provider liveness) are gated behind CRON_SECRET since
// they reveal which integrations are wired up; the unauthenticated response
// stays limited to version/build metadata.

import { ok, handle } from '@/lib/data/api-helpers';
import { messageProviderStatus } from '@/lib/messages/provider';
import { paymentProviderStatus } from '@/lib/payments/provider';
import pkg from '../../../../package.json';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const secret = process.env.CRON_SECRET;
    const authorized = Boolean(secret) && url.searchParams.get('secret') === secret;

    const base = {
      ok: true,
      version: pkg.version,
      builtAt: process.env.NEXT_PUBLIC_BUILT_AT ?? null,
    };

    if (!authorized) return ok(base);

    const status = await messageProviderStatus();
    // Payments belong here for exactly the reason the rest of this route
    // exists: it is the integration whose misconfiguration is most expensive
    // and least visible from outside. No secrets — provider name and flags
    // only (see paymentProviderStatus).
    const paymentsStatus = await paymentProviderStatus().catch(() => null);
    return ok({
      ...base,
      commit: process.env.NEXT_PUBLIC_BUILD_COMMIT ?? null,
      nodeEnv: process.env.NODE_ENV ?? null,
      messages: status,
      payments: paymentsStatus,
    });
  });
}
