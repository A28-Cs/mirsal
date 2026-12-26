// VIORA — Properties collection API
//   GET  /api/properties               -> list all properties
//   POST /api/properties               -> create a property

import { prisma } from '@/lib/prisma';
import { mapProperty } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope, propertyWhere } from '@/lib/auth/scope';
import type { Property } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    const rows = await prisma.property.findMany({
      where: propertyWhere(scope),
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapProperty));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const isOwner = scope?.role === 'owner';
    const body = await parseBody<Partial<Property>>(req);
    if (!body?.name || !body?.nameAr || (!isOwner && !body?.ownerId) || (!isOwner && !body?.operatorId)) {
      return fail('missing_fields');
    }

    // Tenant binding: a property belongs to the operating company managing
    // it. Admins may pass an explicit companyId (e.g. on behalf of a
    // company); operators inherit their own company. Non-admin callers can
    // NEVER override their own company.
    //
    // NOTE: the `isOwner` branch below is UNREACHABLE since 2026-08-20 —
    // owners lost write access to 'properties' in api-permissions.ts, so the
    // proxy rejects them before this handler runs. It is kept because it is
    // still the correct behaviour if the owner self-service flow is ever
    // restored, and because it defines ownerSelfRegistered, which existing
    // rows still carry and assertCanManage() still enforces.
    let companyId: string | null;
    let ownerId: string;
    let operatorId: string;
    if (isOwner) {
      if (!body.companyId) return fail('missing_fields');
      const operatingCompany = await prisma.company.findFirst({
        where: { id: body.companyId, type: 'operator', status: 'active' },
      });
      if (!operatingCompany) return fail('invalid_operating_company', 400);
      const operatorUser = await prisma.user.findFirst({
        where: { companyId: operatingCompany.id, role: 'operator' },
      });
      if (!operatorUser) return fail('operator_company_has_no_manager', 400);
      companyId = operatingCompany.id;
      // An owner can only ever register themselves as the owner — never
      // another user, regardless of what the request body claims.
      ownerId = scope!.userId;
      operatorId = operatorUser.id;
    } else {
      companyId = scope?.isAdmin ? (body.companyId ?? null) : (scope?.companyId ?? null);
      ownerId = body.ownerId!;
      operatorId = body.operatorId!;
    }

    const created = await prisma.property.create({
      data: {
        // Preserve an explicit id if the caller provides one, else cuid().
        ...(body.id ? { id: body.id } : {}),
        name: body.name!,
        nameAr: body.nameAr!,
        address: body.address ?? '',
        city: body.city ?? '',
        type: body.type ?? 'apartment',
        ownerId,
        operatorId,
        companyId,
        // True only when the owner themselves registered it (isOwner branch
        // above) — governs exclusive owner+admin control on this property
        // going forward. See assertCanManage() in [id]/route.ts.
        ownerSelfRegistered: isOwner,
        totalUnits: body.totalUnits ?? 0,
      },
    });

    return ok(mapProperty(created), { status: 201 });
  });
}
