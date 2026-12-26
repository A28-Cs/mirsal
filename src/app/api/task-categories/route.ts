// VIORA — Custom task categories API
//   GET    /api/task-categories   -> list admin-defined custom categories
//   POST   /api/task-categories   -> create a custom category (admin only)
//
// These are the CUSTOM categories only. The three built-ins
// (cleaning/maintenance/general) are provided by the app and are never stored
// here. Any authenticated user may read the list (needed to render task chips);
// only admins may create.

import { prisma } from '@/lib/prisma';
import { mapTaskCategory } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { TaskCategory } from '@/types';

export const dynamic = 'force-dynamic';

/** Built-in keys that may never be used as a custom category key. */
const RESERVED_KEYS = new Set(['cleaning', 'maintenance', 'general']);

/** Normalise a free-text label into a stable, url-safe key. */
function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export async function GET() {
  return handle(async () => {
    const rows = await prisma.taskCategory.findMany({ orderBy: { createdAt: 'asc' } });
    return ok(rows.map(mapTaskCategory));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<Partial<TaskCategory>>(req);
    const labelAr = body?.labelAr?.trim();
    if (!labelAr) return fail('missing_fields');

    const key = body?.key ? slugify(body.key) : slugify(labelAr);
    if (!key) return fail('invalid_key');
    if (RESERVED_KEYS.has(key)) return fail('reserved_key');

    const existing = await prisma.taskCategory.findUnique({ where: { key } });
    if (existing) return fail('duplicate_key', 409);

    const created = await prisma.taskCategory.create({
      data: { key, labelAr, color: body?.color?.trim() || 'slate' },
    });
    return ok(mapTaskCategory(created), { status: 201 });
  });
}
