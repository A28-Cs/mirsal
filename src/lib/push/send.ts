// VIORA — push send fan-out
//
// A user may hold several device tokens (one per device/app install). Sending
// "a push to a user" means sending to every live token they have, pruning any
// FCM reports as no-longer-registered. Fire-and-forget safe: mirrors
// safeNotify's contract — never throws into the caller.

import { prisma } from '@/lib/prisma';
import { getPushProvider } from './provider';

export interface SendPushToUserInput {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export async function sendPushToUser(
  userId: string,
  input: SendPushToUserInput,
): Promise<void> {
  try {
    const tokens = await prisma.pushToken.findMany({
      where: { userId },
      select: { id: true, token: true },
    });
    if (tokens.length === 0) return;

    const provider = getPushProvider();
    const results = await Promise.all(
      tokens.map((t) =>
        provider
          .send({ token: t.token, title: input.title, body: input.body, data: input.data })
          .then((r) => ({ id: t.id, ...r })),
      ),
    );

    const deadIds = results.filter((r) => r.tokenInvalid).map((r) => r.id);
    if (deadIds.length > 0) {
      await prisma.pushToken.deleteMany({ where: { id: { in: deadIds } } });
    }
  } catch (err) {
    console.error(
      '[push] sendPushToUser failed:',
      err instanceof Error ? err.message : err,
    );
  }
}
