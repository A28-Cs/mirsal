// VIORA — Access codes collection API
//   GET  /api/access-codes              -> list all codes
//   GET  /api/access-codes?lockId=...    -> codes on one lock
//   POST /api/access-codes               -> generate + provision a new code
//
// POST flow: generate a PIN via the provider, compute a validity window for the
// code type, push it to the device (mock = instant), then persist the code and
// an audit log ('code_added') atomically.

import { prisma } from '@/lib/prisma';
import { mapAccessCode } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { resolveLockProvider } from '@/lib/locks/provider';
import { windowForType, typeLabelAr, deriveStatus, encodeExternalCodeId } from '@/lib/locks/codes';
import { getRequestScope, mergeWhere, accessCodeWhere, smartLockWhere } from '@/lib/auth/scope';
import type { AccessCode, AccessCodeType } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const url = new URL(req.url);
    const lockId = url.searchParams.get('lockId') ?? undefined;
    const rows = await prisma.accessCode.findMany({
      where: mergeWhere(lockId ? { lockId } : undefined, accessCodeWhere(scope)),
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapAccessCode));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const body = await parseBody<
      Partial<AccessCode> & { start?: string; end?: string }
    >(req);
    if (!body?.lockId) return fail('missing_fields');

    const lock = await prisma.smartLock.findFirst({
      where: mergeWhere({ id: body.lockId }, smartLockWhere(scope)),
    });
    if (!lock) return fail('lock_not_found', 404);

    const type: AccessCodeType = body.type ?? 'guest';

    // Validity window — explicit values win, else default per type.
    const startRaw = body.start ?? body.validFrom;
    const endRaw = body.end ?? body.validTo;
    const win = windowForType(type, {
      start: startRaw ? new Date(startRaw) : undefined,
      end: endRaw ? new Date(endRaw) : undefined,
    });

    const provider = await resolveLockProvider();
    const code = body.code ?? provider.generateCode(4);
    const label = body.label ?? `${typeLabelAr(type)}${body.issuedTo ? ' — ' + body.issuedTo : ''}`;

    // Push the code to the device. The provider returns its own handle, which
    // we persist (prefixed with the lockId) so we can revoke it remotely later.
    // `handle()` normally flattens any thrown error into an opaque
    // 'internal_error' 500 — that's fine for unexpected bugs, but this call
    // fails for specific, actionable reasons (lock never linked to a vendor
    // ID, or its TTLock gateway is offline/unpaired) that are worth telling
    // the caller apart from "the server broke".
    let provisioned;
    try {
      provisioned = await provider.provisionCode({
        lockExternalId: lock.externalId ?? undefined,
        code,
        validFrom: win.validFrom,
        validTo: win.validTo,
        label,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.warn(`[locks] provisionCode failed for lock ${lock.id}:`, detail);
      if (detail.startsWith('ttlock_missing_lockId')) {
        return fail('lock_not_linked', 422, {
          detail: 'This lock has no TTLock lockId — link it in the lock settings first.',
        });
      }
      return fail('lock_provider_error', 502, { detail });
    }
    const externalCodeId = encodeExternalCodeId(lock.externalId, provisioned.externalCodeId);

    const status = deriveStatus(win.validFrom, win.validTo, false);

    // Persist code + audit log atomically.
    const created = await prisma.$transaction(async (tx) => {
      const c = await tx.accessCode.create({
        data: {
          ...(body.id ? { id: body.id } : {}),
          code,
          label,
          type,
          status,
          validFrom: win.validFrom,
          validTo: win.validTo,
          lockId: body.lockId!,
          bookingId: body.bookingId ?? null,
          issuedTo: body.issuedTo ?? null,
          externalCodeId,
        },
      });
      await tx.accessLog.create({
        data: {
          lockId: body.lockId!,
          event: 'code_added',
          actorName: body.issuedTo ?? null,
          codeUsed: code,
          note: `إضافة رمز (${typeLabelAr(type)})`,
        },
      });
      return c;
    });

    return ok(mapAccessCode(created), { status: 201 });
  });
}
