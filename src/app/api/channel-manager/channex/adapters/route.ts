// VIORA — Channex platform catalogue
//
//   GET /api/channel-manager/channex/adapters[?refresh=1]
//     Every platform Channex can connect to, each carrying the exact field
//     schema THAT platform requires (hotel id, hotel code, credentials...).
//
// This is what the operator's «طلب المزامنة» form renders. Nothing about the
// field list is hardcoded in VIORA: Channex declares it, so when Channex adds a
// platform or changes what one needs, the form is already correct.
//
// `stale: true` means the response is the small built-in fallback catalogue —
// Channex is unconfigured or unreachable. The UI says so rather than letting an
// operator submit against a guessed schema without knowing.

import { ok, fail, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { listAdapters } from '@/lib/channel-manager/channex-channels';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin && scope.role !== 'operator') return fail('forbidden', 403);

    // Only an admin may force a refetch — the catalogue is a shared cache and
    // Channex rate-limits, so an operator refreshing a page must not drain it.
    const refresh = scope.isAdmin && new URL(req.url).searchParams.get('refresh') === '1';

    const { adapters, stale } = await listAdapters({ refresh });
    return ok({ stale, adapters });
  });
}
