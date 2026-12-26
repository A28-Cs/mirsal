// VIORA — mock push provider (dev/sandbox)
//
// Does not contact any real service. Logs the push to the server console and
// reports success, so the rest of the pipeline (token storage, notification
// creation) behaves exactly as it would in production.

import type { PushProvider, SendPushInput, SendPushResult } from '../types';

export class MockPushProvider implements PushProvider {
  readonly name = 'mock';
  readonly live = false;

  async send(input: SendPushInput): Promise<SendPushResult> {
    console.log(
      `\n[PUSH][DEV] token=${input.token.slice(0, 12)}… title="${input.title}"\n` +
        `${input.body}\n`,
    );
    return { ok: true };
  }
}
