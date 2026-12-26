// VIORA — Resend email provider (real)
//
// Sends transactional email via the Resend HTTP API (no SDK — a plain fetch
// keeps the bundle small), reusing the same approach as the OTP email sender.
// Selected when MESSAGE_EMAIL_PROVIDER=resend and RESEND_API_KEY is set;
// otherwise the registry falls back to the mock provider.

import type {
  MessageChannelProvider,
  SendMessageInput,
  SendMessageResult,
} from '../types';

/** Read Resend config; returns null when not fully configured (enables fallback). */
export function readResendConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  const from =
    process.env.MESSAGE_FROM_EMAIL ??
    process.env.OTP_FROM_EMAIL ??
    'VIORA <onboarding@resend.dev>';
  return { apiKey, from };
}

/** Default RTL HTML wrapper for a plain-text body. */
export function defaultEmailHtml(subject: string, body: string): string {
  const safeBody = body
    .split('\n')
    .map((line) => line.trim())
    .join('<br/>');
  return `
  <div dir="rtl" style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#2B2B2B">
    <h2 style="margin:0 0 12px">${subject}</h2>
    <div style="color:#333;font-size:15px;line-height:1.9">${safeBody}</div>
    <p style="color:#aaa;font-size:12px;margin:20px 0 0;border-top:1px solid #eee;padding-top:12px">VIORA — منصة إدارة العقارات</p>
  </div>`;
}

export class ResendEmailProvider implements MessageChannelProvider {
  readonly channel = 'email' as const;
  readonly name = 'resend';
  readonly live = true;

  constructor(private readonly cfg: { apiKey: string; from: string }) {}

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    try {
      const subject = input.subject ?? 'رسالة من VIORA';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.cfg.from,
          to: [input.to],
          subject,
          html: input.html ?? defaultEmailHtml(subject, input.body),
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        return { ok: false, error: `resend_${res.status}: ${detail.slice(0, 200)}` };
      }
      const json = (await res.json().catch(() => null)) as { id?: string } | null;
      return { ok: true, providerId: json?.id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'resend_error' };
    }
  }
}
