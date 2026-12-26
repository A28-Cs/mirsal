// VIORA — OTP dev-mode admin toggle (admin only)
//   GET /api/admin/settings/otp-mode        -> { devMode, envDefault, overridden }
//   PUT /api/admin/settings/otp-mode { enabled: boolean }  -> updates the override
//
// When devMode is ON, login uses the fixed dev code (default 1234) and does
// NOT send email. When OFF, login sends a real OTP by email. The value is a
// DB override (app_settings) on top of the OTP_DEV_MODE env default, so an
// admin can flip it from the dashboard without a redeploy.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  isOtpDevMode,
  setOtpDevMode,
  otpDevModeEnvDefault,
  isProductionRuntime,
  getSetting,
  SETTING_KEYS,
} from '@/lib/settings/app-settings';
import { devCode } from '@/lib/auth/otp';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const [devMode, override] = await Promise.all([
      isOtpDevMode(),
      getSetting(SETTING_KEYS.otpDevMode),
    ]);

    return ok({
      devMode,
      envDefault: otpDevModeEnvDefault(),
      overridden: override === 'true' || override === 'false',
      lockedInProduction: isProductionRuntime(),
      devCode: devCode(),
    });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    // Hard lock: never let production write an override that would (if the
    // lock in isOtpDevMode() were ever removed) re-enable fixed-code login.
    if (isProductionRuntime()) return fail('locked_in_production', 409);

    const body = await parseBody<{ enabled?: boolean }>(req);
    if (typeof body?.enabled !== 'boolean') return fail('invalid_input');

    let updatedBy: string | null = null;
    try {
      const u = await prisma.user.findUnique({
        where: { id: scope.userId },
        select: { name: true },
      });
      updatedBy = u?.name ?? null;
    } catch {
      /* non-fatal */
    }

    await setOtpDevMode(body.enabled, updatedBy);

    return ok({
      devMode: body.enabled,
      envDefault: otpDevModeEnvDefault(),
      overridden: true,
      lockedInProduction: false,
      devCode: devCode(),
    });
  });
}
