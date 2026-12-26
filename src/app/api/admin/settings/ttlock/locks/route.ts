// VIORA — TTLock linked-locks lookup (admin only)
//   GET /api/admin/settings/ttlock/locks -> every lock registered under the
//   configured TTLock account (name, lockId, MAC, battery, gateway). Lets an
//   admin find the numeric lockId needed for SmartLock.externalId without
//   leaving VIORA or running anything outside the browser.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { resolveTtlockConfig } from '@/lib/settings/app-settings';
import { listAccountLocks } from '@/lib/locks/providers/ttlock-account';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const cfg = await resolveTtlockConfig();
    if (!cfg.complete || !cfg.config) {
      return ok({ locks: [], error: 'الإعدادات غير مكتملة — أدخل جميع بيانات الاعتماد أولاً.' });
    }

    try {
      const locks = await listAccountLocks(cfg.config);
      return ok({ locks });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل جلب قائمة الأقفال من TTLock';
      return ok({ locks: [], error: message });
    }
  });
}
