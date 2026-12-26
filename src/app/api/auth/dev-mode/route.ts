// VIORA — public OTP dev-mode probe.
//   GET /api/auth/dev-mode -> { devMode: boolean }
//
// Anonymous, side-effect free. The login page calls this on mount to decide
// whether to show the "quick demo login" panel, which only makes sense while
// login runs on the fixed dev code. In production (dev mode off) it returns
// false and the panel stays hidden.

import { ok, handle } from '@/lib/data/api-helpers';
import { isOtpDevMode } from '@/lib/settings/app-settings';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    return ok({ devMode: await isOtpDevMode() });
  });
}
