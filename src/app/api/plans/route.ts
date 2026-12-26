// VIORA — Plans collection API
//   GET  /api/plans            -> list plans
//                                 (public: visible only; ?all=1 admin: everything)
//   POST /api/plans            -> create a new plan (admin)

import { prisma } from '@/lib/prisma';
import { mapPlan } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import type { Plan, PlanAudience, BillingPeriod } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_AUDIENCE: PlanAudience[] = ['operator', 'cleaning', 'maintenance', 'owner', 'all'];
const VALID_PERIOD: BillingPeriod[] = ['monthly', 'yearly'];

function slugify(input: string): string {
  const base = input
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return base || `plan-${Date.now()}`;
}

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const includeAll = url.searchParams.get('all') === '1';
    const rows = await prisma.plan.findMany({
      where: includeAll ? undefined : { visible: true },
      orderBy: [{ sortOrder: 'asc' }, { priceMinor: 'asc' }],
    });
    return ok(rows.map(mapPlan));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<Partial<Plan>>(req);
    if (!body?.name) return fail('missing_name');
    if (body.audience && !VALID_AUDIENCE.includes(body.audience)) {
      return fail('invalid_audience');
    }
    if (body.period && !VALID_PERIOD.includes(body.period)) {
      return fail('invalid_period');
    }

    let slug = body.slug ? slugify(body.slug) : slugify(body.name);
    // Ensure uniqueness.
    const existing = await prisma.plan.findUnique({ where: { slug } });
    if (existing) slug = `${slug}-${Date.now().toString(36)}`;

    const created = await prisma.plan.create({
      data: {
        name: body.name,
        slug,
        description: body.description ?? null,
        priceMinor: Number.isFinite(body.priceMinor) ? Number(body.priceMinor) : 0,
        isCustomPrice: body.isCustomPrice ?? false,
        currency: body.currency || 'SAR',
        period: body.period ?? 'monthly',
        audience: body.audience ?? 'all',
        features: Array.isArray(body.features) ? body.features : [],
        maxUnits: Number.isFinite(body.maxUnits) ? Number(body.maxUnits) : -1,
        maxUsers: Number.isFinite(body.maxUsers) ? Number(body.maxUsers) : -1,
        highlighted: body.highlighted ?? false,
        visible: body.visible ?? true,
        sortOrder: Number.isFinite(body.sortOrder) ? Number(body.sortOrder) : 0,
      },
    });
    return ok(mapPlan(created), { status: 201 });
  });
}
