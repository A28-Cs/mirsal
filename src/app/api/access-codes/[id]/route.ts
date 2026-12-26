// VIORA — Single access code API
//   DELETE /api/access-codes/:id  -> revoke a code (soft: keeps history)
//
// Revoking removes the code from the device (mock = no-op), marks it revoked,
// and appends a 'code_revoked' audit log. The row is kept so the access trail
// stays intact; status becomes 'revoked'.

import { prisma } from '@/lib/prisma';
import { mapAccessCode } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { resolveLockProvider } from '@/lib/locks/provider';
import { getRequestScope, mergeWhere, accessCodeWhere } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const { id } = await params;
    const code = await prisma.accessCode.findFirst({
      where: mergeWhere({ id }, accessCodeWhere(scope)),
    });
    if (!code) return fail('not_found', 404);
    if (code.status === 'revoked') {
      return ok(mapAccessCode(code)); // already revoked — idempotent
    }

    // Remove from the device first (mock = instant no-op). Pass the vendor's
    // stored handle so a real provider (TTLock) can delete the exact passcode.
    const provider = await resolveLockProvider();
    await provider.revokeCode(code.externalCodeId ?? undefined, code.code);

    const revoked = await prisma.$transaction(async (tx) => {
      const c = await tx.accessCode.update({
        where: { id },
        data: { status: 'revoked', revokedAt: new Date() },
      });
      await tx.accessLog.create({
        data: {
          lockId: code.lockId,
          event: 'code_revoked',
          actorName: code.issuedTo,
          codeUsed: code.code,
          note: `إلغاء رمز (${code.label})`,
        },
      });
      return c;
    });

    return ok(mapAccessCode(revoked));
  });
}
