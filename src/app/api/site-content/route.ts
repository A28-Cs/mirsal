// VIORA — Landing-page CMS API
//   GET  /api/site-content            -> resolved bundle (defaults + override),
//                                        public. ?raw=1 (admin) -> raw override
//                                        + defaults, for the editor.
//   PUT  /api/site-content            -> save the override (admin only)
//
// The public landing page reads the resolved bundle server-side; the admin
// editor reads ?raw=1 to know exactly which fields were overridden vs default.

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  getMarketingContent,
  getMarketingOverride,
  defaultMarketing,
  saveMarketingOverride,
  type MarketingOverride,
} from '@/lib/data/site-content';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const raw = url.searchParams.get('raw') === '1';

    if (raw) {
      // Editor mode: must be admin; return defaults + the stored override so the
      // UI can show "(default)" placeholders and only persist real changes.
      const scope = await getRequestScope();
      if (!scope) return fail('unauthorized', 401);
      if (!scope.isAdmin) return fail('forbidden', 403);
      const [override] = await Promise.all([getMarketingOverride()]);
      return ok({ defaults: defaultMarketing(), override });
    }

    // Public: the merged bundle the landing page renders.
    const content = await getMarketingContent();
    return ok(content);
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<MarketingOverride>(req);
    if (!body || typeof body !== 'object') return fail('invalid_body');
    // Only the two known locale keys are accepted; anything else is ignored.
    const override: MarketingOverride = {
      ar: (body.ar && typeof body.ar === 'object' ? body.ar : {}) as MarketingOverride['ar'],
      en: (body.en && typeof body.en === 'object' ? body.en : {}) as MarketingOverride['en'],
    };

    // Cache the editor's display name for the audit field.
    let updatedBy: string | null = null;
    try {
      const u = await prisma.user.findUnique({ where: { id: scope.userId }, select: { name: true } });
      updatedBy = u?.name ?? null;
    } catch {
      /* non-fatal */
    }

    await saveMarketingOverride(override, updatedBy);
    // Return the freshly resolved bundle so the editor can confirm the result.
    const content = await getMarketingContent();
    return ok(content);
  });
}
