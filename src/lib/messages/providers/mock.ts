// VIORA — mock message providers (dev/sandbox)
//
// Neither contacts a real external service. They log the message to the server
// console and report success with a synthetic provider id, so the rest of the
// pipeline (DB persistence, notifications) behaves exactly as it would in
// production.

import { randomBytes } from 'crypto';
import type {
  MessageChannelProvider,
  SendMessageInput,
  SendMessageResult,
} from '../types';

function mockId(prefix: string): string {
  return `${prefix}-${randomBytes(8).toString('hex')}`;
}

export class MockEmailProvider implements MessageChannelProvider {
  readonly channel = 'email' as const;
  readonly name = 'mock';
  readonly live = false;

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    console.log(
      `\n[MSG][DEV][email] to=${input.to} subject="${input.subject ?? ''}"\n` +
        `${input.body}\n`,
    );
    return { ok: true, providerId: mockId('mock-email') };
  }
}

export class MockSmsProvider implements MessageChannelProvider {
  readonly channel = 'sms' as const;
  readonly name = 'mock';
  readonly live = false;

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    console.log(`\n[MSG][DEV][sms] to=${input.to}\n${input.body}\n`);
    return { ok: true, providerId: mockId('mock-sms') };
  }
}
