// VIORA — OurSMS ("رسائلنا") SMS provider (real)
//
// Sends SMS via the OurSMS HTTP API. Selected when MESSAGE_SMS_PROVIDER=oursms
// and the credentials (API key + sender id) are set; otherwise the registry
// falls back to the mock SMS provider.
//
// API reference: https://docs.oursms.com/api/v1/
//   Base URL : https://api.oursms.com
//   Auth     : Authorization: Bearer <API_KEY>
//   Send     : POST /msgs/sms   body { src, dests: string[], body }
//   Balance  : GET  /billing/credits  -> { credits }

import type {
  MessageChannelProvider,
  SendMessageInput,
  SendMessageResult,
} from '../types';
import { toDialingDigits } from '@/lib/phone';

const DEFAULT_BASE = 'https://api.oursms.com';

export interface OurSmsConfig {
  apiKey: string;
  /** Sender ID (the "src" / اسم المرسل). */
  senderId: string;
  baseUrl: string;
  /** transactional|promotional — OTP/booking messages are transactional. */
  msgClass: 'transactional' | 'promotional';
}

/** Read OurSMS config; returns null when not fully configured (enables fallback). */
export function readOurSmsConfig(): OurSmsConfig | null {
  const apiKey = process.env.OURSMS_API_KEY;
  const senderId = process.env.OURSMS_SENDER_ID;
  if (!apiKey || !senderId) return null;
  return {
    apiKey,
    senderId,
    baseUrl: (process.env.OURSMS_API_BASE || DEFAULT_BASE).replace(/\/+$/, ''),
    msgClass:
      process.env.OURSMS_MSG_CLASS === 'promotional'
        ? 'promotional'
        : 'transactional',
  };
}

/**
 * Normalise a phone number to OurSMS's expected international format
 * (digits only, with country code, no leading +/00). Saudi local numbers like
 * 05XXXXXXXX become 9665XXXXXXXX. Non-Saudi numbers keep their own code — see
 * lib/phone, which owns this for every send path.
 */
export function normalizeSaudiNumber(raw: string): string {
  return toDialingDigits(raw);
}

export class OurSmsProvider implements MessageChannelProvider {
  readonly channel = 'sms' as const;
  readonly name = 'oursms';
  readonly live = true;

  constructor(private readonly cfg: OurSmsConfig) {}

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    try {
      const dest = normalizeSaudiNumber(input.to);
      if (!dest) return { ok: false, error: 'invalid_destination' };

      const res = await fetch(`${this.cfg.baseUrl}/msgs/sms`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          src: this.cfg.senderId,
          dests: [dest],
          body: input.body,
          msgClass: this.cfg.msgClass,
        }),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        return { ok: false, error: `oursms_${res.status}: ${detail.slice(0, 200)}` };
      }

      // The send endpoint returns an accepted payload; capture any message id
      // the API echoes back for later status polling.
      const json = (await res.json().catch(() => null)) as
        | { msgId?: string; jobId?: string; id?: string; messageId?: string }
        | null;
      const providerId =
        json?.msgId ?? json?.jobId ?? json?.id ?? json?.messageId ?? undefined;
      return { ok: true, providerId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'oursms_error' };
    }
  }

  /** Query the account SMS balance (credits). Returns null on failure. */
  async getBalance(): Promise<number | null> {
    try {
      const res = await fetch(`${this.cfg.baseUrl}/billing/credits`, {
        headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
      });
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as { credits?: number } | null;
      return typeof json?.credits === 'number' ? json.credits : null;
    } catch {
      return null;
    }
  }
}
