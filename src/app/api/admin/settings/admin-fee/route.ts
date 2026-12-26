// VIORA — Administrative fee rate admin toggle (admin only)
//   GET /api/admin/settings/admin-fee        -> { rate, source }
//   PUT /api/admin/settings/admin-fee { rate: number }  -> updates the platform default
//
// The rate is a DB override (app_settings) on top of DEFAULT_ADMIN_FEE_RATE,
// so an admin can change it from the dashboard without a redeploy. A
// per-company override (Company.adminFeeRate) can still win for a specific
// tenant — see resolveAdminFeeRate — but this endpoint only manages the
// platform-wide default.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { getSetting } from '@/lib/settings/app-settings';
import {
  DEFAULT_ADMIN_FEE_RATE,
  ADMIN_FEE_SETTING_KEY,
  setAdminFeeRate,
  normalizeFeeRate,
} from '@/lib/finance/admin-fee';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const override = await getSetting(ADMIN_FEE_SETTING_KEY);
    const rate = override != null && Number.isFinite(Number(override))
      ? normalizeFeeRate(Number(override))
      : DEFAULT_ADMIN_FEE_RATE;

    return ok({
      rate,
      default: DEFAULT_ADMIN_FEE_RATE,
      overridden: override != null,
    });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ rate?: number }>(req);
    if (typeof body?.rate !== 'number' || !Number.isFinite(body.rate) || body.rate < 0 || body.rate > 100) {
      return fail('invalid_input');
    }

    let updatedBy: string | null = null;
    try {
      const u = await prisma.user.findUnique({ where: { id: scope.userId }, select: { name: true } });
      updatedBy = u?.name ?? null;
    } catch {
      /* non-fatal */
    }

    await setAdminFeeRate(body.rate, updatedBy);

    return ok({ rate: normalizeFeeRate(body.rate), default: DEFAULT_ADMIN_FEE_RATE, overridden: true });
  });
}
