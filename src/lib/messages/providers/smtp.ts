// VIORA — SMTP email provider (real)
//
// Sends transactional email through any SMTP server via nodemailer. Selected
// when MESSAGE_EMAIL_PROVIDER=smtp and the SMTP_* env vars are set; otherwise
// the registry falls back to the mock provider (dev/sandbox safe).
//
//   SMTP_HOST        e.g. mail.example.com
//   SMTP_PORT        e.g. 465 (SSL) or 587 (STARTTLS)   (default: 587)
//   SMTP_USER        SMTP username (usually the full email address)
//   SMTP_PASSWORD    SMTP password
//   SMTP_SECURE      'true' to force implicit TLS (auto-true when port=465)
//   MESSAGE_FROM_EMAIL   the From header (default: SMTP_USER)
//
// The transporter is created lazily and cached on the instance.

import type { Transporter } from 'nodemailer';
import type {
  MessageChannelProvider,
  SendMessageInput,
  SendMessageResult,
} from '../types';
import { defaultEmailHtml } from './resend';

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  secure: boolean;
  from: string;
}

/** Read SMTP config; returns null when not fully configured (enables fallback). */
export function readSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASSWORD;
  if (!host || !user || !password) return null;

  const port = Number(process.env.SMTP_PORT) || 587;
  // Port 465 is implicit TLS; otherwise honour SMTP_SECURE (STARTTLS on 587).
  const secure =
    process.env.SMTP_SECURE != null
      ? process.env.SMTP_SECURE.toLowerCase() === 'true'
      : port === 465;
  const from = process.env.MESSAGE_FROM_EMAIL ?? user;

  return { host, port, user, password, secure, from };
}

export class SmtpEmailProvider implements MessageChannelProvider {
  readonly channel = 'email' as const;
  readonly name = 'smtp';
  readonly live = true;

  private transporter: Transporter | null = null;

  constructor(private readonly cfg: SmtpConfig) {}

  private async getTransporter(): Promise<Transporter> {
    if (this.transporter) return this.transporter;
    // Dynamic import keeps nodemailer out of the bundle until first real send.
    const nodemailer = await import('nodemailer');
    this.transporter = nodemailer.createTransport({
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      auth: { user: this.cfg.user, pass: this.cfg.password },
    });
    return this.transporter;
  }

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    try {
      const subject = input.subject ?? 'رسالة من VIORA';
      const transporter = await this.getTransporter();
      const info = await transporter.sendMail({
        from: this.cfg.from,
        to: input.to,
        subject,
        text: input.body,
        html: input.html ?? defaultEmailHtml(subject, input.body),
      });
      return { ok: true, providerId: info.messageId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'smtp_error' };
    }
  }

  /** Verify the SMTP connection/credentials (used by the admin test button). */
  async verify(): Promise<{ ok: boolean; error?: string }> {
    try {
      const transporter = await this.getTransporter();
      await transporter.verify();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'smtp_verify_failed' };
    }
  }
}
