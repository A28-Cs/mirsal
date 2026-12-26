// VIORA — Unit documents API
//   GET  /api/units/:id/documents   -> list documents attached to a unit
//   POST /api/units/:id/documents   -> attach a new document to the unit
//
// These documents are linked DIRECTLY to a unit (inventory lists, appliance
// manuals, inspection reports, insurance, floor plans, ...). Visibility follows
// the same tenant-isolation rules as the unit's parent property: admins see
// everything; a company user only sees documents for their own company's units.

import { prisma } from '@/lib/prisma';
import { mapUnitDocument } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { UnitDocument } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

// A base64 file inflates ~33%; ~20MB of base64 ≈ a 15MB source (PDF or scan).
const MAX_FILE_DATA_LEN = 20_000_000;
const ALLOWED_CATEGORIES = [
  'inventory',
  'manual',
  'insurance',
  'inspection',
  'floor_plan',
  'other',
];

type ResolveResult =
  | { ok: false; error: string; status: number }
  | {
      ok: true;
      scope: NonNullable<Awaited<ReturnType<typeof getRequestScope>>>;
      unit: { id: string; companyId: string | null; ownerSelfRegistered: boolean };
    };

/**
 * Resolve the unit + confirm the caller may SEE it (via parent property).
 * Visibility only — the operator of a unit on an `ownerSelfRegistered`
 * property can still see its documents (companyId scope); POST additionally
 * blocks that case below since attaching a document is a mutation.
 */
async function resolveUnit(id: string): Promise<ResolveResult> {
  const scope = await getRequestScope();
  if (!scope) return { ok: false, error: 'unauthorized', status: 401 };
  const unit = await prisma.unit.findUnique({
    where: { id },
    select: { id: true, property: { select: { companyId: true, ownerId: true, ownerSelfRegistered: true } } },
  });
  if (!unit) return { ok: false, error: 'not_found', status: 404 };
  const companyId = unit.property.companyId;
  // Admins: full access. An owner: only units on properties they personally
  // own (checked via ownerId — an owner's scope.companyId is an unrelated
  // billing shell, see lib/auth/scope.ts). Company users: only their own
  // company's units. Executors (cleaning/maintenance crews) do not browse
  // the unit cabinet.
  if (!scope.isAdmin) {
    if (scope.isExecutor) return { ok: false, error: 'forbidden', status: 403 };
    if (scope.role === 'owner') {
      if (unit.property.ownerId !== scope.userId) return { ok: false, error: 'forbidden', status: 403 };
    } else if (!scope.companyId || companyId !== scope.companyId) {
      return { ok: false, error: 'forbidden', status: 403 };
    }
  }
  return { ok: true, scope, unit: { id: unit.id, companyId, ownerSelfRegistered: unit.property.ownerSelfRegistered } };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const res = await resolveUnit(id);
    if (!res.ok) return fail(res.error, res.status);

    const rows = await prisma.unitDocument.findMany({
      where: { unitId: id },
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapUnitDocument));
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const res = await resolveUnit(id);
    if (!res.ok) return fail(res.error, res.status);
    const { scope, unit } = res;
    // Attaching a document is a mutation: block the operator on a unit whose
    // property the owner self-registered (owner+admin-exclusive control).
    if (!scope.isAdmin && scope.role !== 'owner' && unit.ownerSelfRegistered) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<Partial<UnitDocument>>(req);
    const title = body?.title?.trim();
    const fileData = body?.fileData;
    const fileName = body?.fileName?.trim();
    if (!title || !fileData || !fileName) return fail('missing_fields');

    // Accept PDFs and images (both stored as data-URLs).
    if (!/^data:(application\/pdf|image\/)/i.test(fileData)) {
      return fail('invalid_file_type');
    }
    if (fileData.length > MAX_FILE_DATA_LEN) return fail('file_too_large');

    const category =
      body?.category && ALLOWED_CATEGORIES.includes(body.category)
        ? body.category
        : 'other';
    const fileType =
      body?.fileType?.trim() ||
      fileData.slice(5, fileData.indexOf(';')) ||
      'application/octet-stream';

    const me = await prisma.user
      .findUnique({ where: { id: scope.userId }, select: { name: true } })
      .catch(() => null);

    const created = await prisma.unitDocument.create({
      data: {
        title,
        notes: body?.notes?.trim() || null,
        category,
        fileData,
        fileName,
        fileSize: typeof body?.fileSize === 'number' ? body.fileSize : 0,
        fileType,
        unitId: unit.id,
        // Cache the unit's company for isolation on future reads.
        companyId: unit.companyId ?? null,
        uploadedBy: scope.userId,
        uploaderName: me?.name ?? null,
      },
    });

    return ok(mapUnitDocument(created), { status: 201 });
  });
}
