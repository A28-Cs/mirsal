// VIORA — Push token registration API
//   POST   /api/push-tokens   -> register/refresh the caller's device token
//   DELETE /api/push-tokens   -> remove a device token (e.g. on logout)
//
// Scoped to the SESSION (getSessionUser), never a client-supplied userId —
// a device may only ever register itself against the currently signed-in
// user. Every signed-in role may register a device (see api-permissions.ts).

import { prisma } from '@/lib/prisma';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getSessionUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user) return fail('unauthorized', 401);

    const body = await parseBody<{ token?: string; platform?: string }>(req);
    if (!body?.token) return fail('missing_fields');

    // A token belongs to exactly one user at a time — if it was previously
    // registered under a different account on the same device (e.g. a shared
    // tablet that logged out and a different worker logged in), re-point it
    // rather than erroring on the unique constraint.
    await prisma.pushToken.upsert({
      where: { token: body.token },
      create: {
        token: body.token,
        userId: user.id,
        platform: body.platform ?? 'android',
      },
      update: {
        userId: user.id,
        platform: body.platform ?? 'android',
      },
    });

    return ok({ registered: true }, { status: 201 });
  });
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user) return fail('unauthorized', 401);

    const body = await parseBody<{ token?: string }>(req);
    if (!body?.token) return fail('missing_fields');

    // Only ever delete a token that belongs to the caller — never lets one
    // session remove another user's registered device.
    await prisma.pushToken.deleteMany({
      where: { token: body.token, userId: user.id },
    });

    return ok({ removed: true });
  });
}
