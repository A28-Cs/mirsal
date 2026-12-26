// VIORA — Lock provider status
//   GET /api/locks/status  -> which provider is active and whether it's live
//
// Used by the UI to show a "simulation" vs "live (TTLock)" badge so operators
// always know whether actions hit real hardware.

import { ok, handle } from '@/lib/data/api-helpers';
import { resolveLockProvider } from '@/lib/locks/provider';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    // DB-aware resolution: an admin-configured TTLock integration (app_settings)
    // wins over env, so the badge reflects the live Settings state.
    const provider = await resolveLockProvider();
    return ok({
      provider: provider.name,
      live: provider.live,
    });
  });
}
