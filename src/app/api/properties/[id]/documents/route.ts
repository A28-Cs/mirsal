// VIORA — Property documents API
//   GET  /api/properties/:id/documents   -> list documents attached to a property
//   POST /api/properties/:id/documents   -> attach a new document to the property
//
// These documents are linked DIRECTLY to a property (title deeds, permits,
// insurance, inspection reports, floor plans, ...). Visibility follows the
// same tenant-isolation rules as the property itself: admins see everything;
// a company user only sees documents for their own company's properties; a
// property's own owner sees only that property's documents (mirrors
// assertCanManage in api/properties/[id]/route.ts).

import { prisma } from '@/lib/prisma';
import { mapPropertyDocument } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { PropertyDocument } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

// A base64 file inflates ~33%; ~20MB of base64 ≈ a 15MB source (PDF or scan).
const MAX_FILE_DATA_LEN = 20_000_000;
const ALLOWED_CATEGORIES = [
  'deed',
  'permit',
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
      prop: { id: string; companyId: string | null; ownerId: string; ownerSelfRegistered: boolean };
    };

/**
 * Resolve the property + confirm the caller may SEE it. Note this is
 * visibility only — the operator of an `ownerSelfRegistered` property can
 * still see (and therefore read) its documents, matching companyId scope
 * everywhere else; POST additionally blocks that case below since attaching
 * a document is a mutation (mirrors assertCanManage() in
 * api/properties/[id]/route.ts).
 */
async function resolveProperty(id: string): Promise<ResolveResult> {
  const scope = await getRequestScope();
  if (!scope) return { ok: false, error: 'unauthorized', status: 401 };
  const prop = await prisma.property.findUnique({
    where: { id },
    select: { id: true, companyId: true, ownerId: true, ownerSelfRegistered: true },
  });
  if (!prop) return { ok: false, error: 'not_found', status: 404 };
  // Admins: full access. An owner: only their own property (checked via
  // ownerId — an owner's scope.companyId is an unrelated billing shell, see
  // lib/auth/scope.ts). Company users: only their own company's properties.
  // Executors (cleaning/maintenance crews) do not browse the property cabinet.
  if (!scope.isAdmin) {
    if (scope.isExecutor) return { ok: false, error: 'forbidden', status: 403 };
    if (scope.role === 'owner') {
      if (prop.ownerId !== scope.userId) return { ok: false, error: 'forbidden', status: 403 };
    } else if (!scope.companyId || prop.companyId !== scope.companyId) {
      return { ok: false, error: 'forbidden', status: 403 };
    }
  }
  return { ok: true, scope, prop };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const res = await resolveProperty(id);
    if (!res.ok) return fail(res.error, res.status);

    const rows = await prisma.propertyDocument.findMany({
      where: { propertyId: id },
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapPropertyDocument));
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const res = await resolveProperty(id);
    if (!res.ok) return fail(res.error, res.status);
    const { scope, prop } = res;
    // Attaching a document is a mutation: block the operator on a property
    // the owner self-registered (owner+admin-exclusive control).
    if (!scope.isAdmin && scope.role !== 'owner' && prop.ownerSelfRegistered) {
      return fail('forbidden', 403);
    }

    const body = await parseBody<Partial<PropertyDocument>>(req);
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
    // Derive the mime from the data-URL prefix (defensive; UI also sends it).
    const fileType =
      body?.fileType?.trim() ||
      fileData.slice(5, fileData.indexOf(';')) ||
      'application/octet-stream';

    const me = await prisma.user
      .findUnique({ where: { id: scope.userId }, select: { name: true } })
      .catch(() => null);

    const created = await prisma.propertyDocument.create({
      data: {
        title,
        notes: body?.notes?.trim() || null,
        category,
        fileData,
        fileName,
        fileSize: typeof body?.fileSize === 'number' ? body.fileSize : 0,
        fileType,
        propertyId: prop.id,
        // Cache the property's company for isolation on future reads.
        companyId: prop.companyId ?? null,
        uploadedBy: scope.userId,
        uploaderName: me?.name ?? null,
      },
    });

    return ok(mapPropertyDocument(created), { status: 201 });
  });
}
