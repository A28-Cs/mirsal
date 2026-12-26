// VIORA — Channel Manager status
//   GET /api/channel-manager/status -> aggregator name, live/mock, and the
//   list of OTA channels it can currently distribute to.
//
// Session-gated (operators/admin manage channels). Used by the Channel Manager
// panel to show whether a real aggregator is connected or we're in demo mode.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { resolveChannelManagerProvider } from '@/lib/channel-manager/provider';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (scope.role !== 'admin' && scope.role !== 'operator') return fail('forbidden', 403);

    const provider = await resolveChannelManagerProvider();
    const channels = await provider.channels();
    return ok({
      provider: provider.name,
      live: provider.live,
      channels,
    });
  });
}
