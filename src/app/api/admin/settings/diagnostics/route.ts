// VIORA — configuration diagnostics (admin only)
//   GET    /api/admin/settings/diagnostics        -> one row per registered
//                                                    app_settings key: where
//                                                    its effective value
//                                                    comes from (db/env/unset)
//                                                    and whether it's usable.
//   DELETE /api/admin/settings/diagnostics { keys } -> reset named keys back
//                                                    to their env default
//                                                    (deletes the DB row).
//
// This is the generic "reset to env" capability the rest of the settings
// system was missing — see the `otp_dev_mode` migration
// (prisma/migrations/20260808120000_clear_otp_dev_mode_override) for what an
// admin previously had to do (ship a SQL migration) to undo a stray DB
// override. It's also the single screen that would have caught the OTP-email
// bug that motivated this whole effort: an integration silently resolving to
// "unset"/mock now shows up here instead of only failing at send time.

import { getRequestScope } from '@/lib/auth/scope';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { describeSettings, clearSettings } from '@/lib/settings/app-settings';
import { allSettingSpecs } from '@/lib/settings/registry';
import { messageProviderStatus } from '@/lib/messages/provider';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    // `settings` shows where each field comes from (db/env/unset); `messages`
    // shows what dispatchMessage() actually resolves each channel to right
    // now — the gap between the two is exactly what let vioraops.vip run for
    // days with email silently falling back to a fake-success mock.
    const [diagnostics, messages] = await Promise.all([
      describeSettings(),
      messageProviderStatus(),
    ]);
    return ok({ settings: diagnostics, messages });
  });
}

/** Reset one or more settings back to their env default (deletes the DB row). */
export async function DELETE(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ keys?: unknown }>(req);
    if (!body || !Array.isArray(body.keys) || body.keys.length === 0) {
      return fail('invalid_input');
    }

    // Only ever delete keys we actually know about — an admin-only route is
    // low risk, but there's no reason to let this become a generic "delete
    // any row from app_settings by key" primitive.
    const known = new Set(allSettingSpecs().map((s) => s.key));
    const keys = body.keys.filter((k): k is string => typeof k === 'string' && known.has(k));
    if (keys.length === 0) return fail('no_known_keys');

    await clearSettings(keys);
    const diagnostics = await describeSettings();
    return ok({ cleared: keys, settings: diagnostics });
  });
}
