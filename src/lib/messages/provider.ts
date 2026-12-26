// VIORA — message provider registry (with safe fallback)
//
// Resolves the active email + SMS providers from env, caching the result.
// Mirrors the smart-lock provider registry: if a "real" provider is requested
// but its credentials are incomplete, we log a warning and fall back to the
// mock provider so the app keeps working (dev/sandbox safe by default).
//
//   MESSAGE_EMAIL_PROVIDER    = mock | resend | smtp  (default: mock)
//   MESSAGE_SMS_PROVIDER      = mock | oursms         (default: mock)
//   MESSAGE_WHATSAPP_PROVIDER = mock | wwebjs | waslatech (default: mock)

import type { MessageChannel } from '@/types';
import type { MessageChannelProvider, SendMessageInput, SendMessageResult } from './types';
import { MockEmailProvider, MockSmsProvider } from './providers/mock';
import { ResendEmailProvider, readResendConfig } from './providers/resend';
import { SmtpEmailProvider, readSmtpConfig } from './providers/smtp';
import { OurSmsProvider, readOurSmsConfig } from './providers/oursms';
import {
  MockWhatsAppProvider,
  WwebjsWhatsAppProvider,
  readWwebjsConfig,
  WaslaTechWhatsAppProvider,
  readWaslaTechConfig,
  WASLATECH_DEFAULT_BASE,
  MetaCloudWhatsAppProvider,
  TwilioWhatsAppProvider,
  Dialog360WhatsAppProvider,
} from './providers/whatsapp';
import { resolveWhatsAppConfig, resolveEmailConfig, isProductionRuntime } from '@/lib/settings/app-settings';

// Providers are rebuilt from env every PROVIDER_CACHE_TTL_MS instead of once
// per process lifetime — otherwise an updated RESEND_API_KEY / SMTP_* /
// MESSAGE_*_PROVIDER value in .env silently never takes effect until the
// process is fully restarted (mirrors the DB-settings cache in app-settings.ts).
const PROVIDER_CACHE_TTL_MS = 5_000;

type CachedProvider = { provider: MessageChannelProvider; at: number };

let emailCache: CachedProvider | null = null;
let smsCache: CachedProvider | null = null;
let whatsappCache: CachedProvider | null = null;

function isFresh(entry: CachedProvider | null): entry is CachedProvider {
  return !!entry && Date.now() - entry.at < PROVIDER_CACHE_TTL_MS;
}

function buildEmail(): MessageChannelProvider {
  const choice = (process.env.MESSAGE_EMAIL_PROVIDER || 'mock').toLowerCase();
  if (choice === 'smtp') {
    const cfg = readSmtpConfig();
    if (cfg) return new SmtpEmailProvider(cfg);
    console.warn(
      '[messages] MESSAGE_EMAIL_PROVIDER=smtp but SMTP_HOST / SMTP_USER / SMTP_PASSWORD missing — falling back to mock email provider.',
    );
  }
  if (choice === 'resend') {
    const cfg = readResendConfig();
    if (cfg) return new ResendEmailProvider(cfg);
    console.warn(
      '[messages] MESSAGE_EMAIL_PROVIDER=resend but RESEND_API_KEY missing — falling back to mock email provider.',
    );
  }
  return new MockEmailProvider();
}

/**
 * Fails loudly instead of silently mocking — mirrors UnconfiguredEmailProvider
 * below. Without this, an unconfigured/misconfigured SMS setup in production
 * (MESSAGE_SMS_PROVIDER unset, or OURSMS_API_KEY/OURSMS_SENDER_ID missing)
 * silently fell back to MockSmsProvider, which always reports `ok: true` —
 * an automation rule or booking welcome message would show as "sent" in
 * every log with nothing ever actually reaching the guest's phone, and
 * nothing anywhere would say why. That's exactly what a client hit: an
 * enabled "send welcome message" automation, a real booking, no message.
 */
export class UnconfiguredSmsProvider implements MessageChannelProvider {
  readonly channel = 'sms' as const;
  readonly name = 'unconfigured';
  readonly live = false;

  async send(_input: SendMessageInput): Promise<SendMessageResult> {
    return { ok: false, error: 'sms_not_configured' };
  }
}

function buildSms(): MessageChannelProvider {
  const choice = (process.env.MESSAGE_SMS_PROVIDER || 'mock').toLowerCase();
  if (choice === 'oursms') {
    const cfg = readOurSmsConfig();
    if (cfg) return new OurSmsProvider(cfg);
    console.warn(
      '[messages] MESSAGE_SMS_PROVIDER=oursms but OURSMS_API_KEY / OURSMS_SENDER_ID missing — falling back.',
    );
  }
  if (isProductionRuntime()) return new UnconfiguredSmsProvider();
  return new MockSmsProvider();
}

/** Fails loudly instead of silently mocking — mirrors UnconfiguredSmsProvider/UnconfiguredEmailProvider. */
export class UnconfiguredWhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'unconfigured';
  readonly live = false;

  async send(_input: SendMessageInput): Promise<SendMessageResult> {
    return { ok: false, error: 'whatsapp_not_configured' };
  }
}

function buildWhatsApp(): MessageChannelProvider {
  const choice = (process.env.MESSAGE_WHATSAPP_PROVIDER || 'mock').toLowerCase();
  if (choice === 'wwebjs') {
    const cfg = readWwebjsConfig();
    if (cfg) return new WwebjsWhatsAppProvider(cfg);
    console.warn(
      '[messages] MESSAGE_WHATSAPP_PROVIDER=wwebjs but WHATSAPP_SERVICE_URL missing — falling back to mock WhatsApp provider.',
    );
  }
  if (choice === 'waslatech') {
    const cfg = readWaslaTechConfig();
    if (cfg) return new WaslaTechWhatsAppProvider(cfg);
    console.warn(
      '[messages] MESSAGE_WHATSAPP_PROVIDER=waslatech but WASLATECH_DEVICE_ID / WASLATECH_DEVICE_TOKEN missing — falling back.',
    );
  }
  // Same fail-loud-in-production reasoning as SMS/email: this is the tail of
  // resolveWhatsAppProvider()'s fallback chain (DB-configured Meta/Twilio/
  // 360dialog > env wwebjs/waslatech > here). Silently mocking here made an
  // enabled "booking_confirmed" WhatsApp template (or any custom automation
  // on the whatsapp channel) log as sent successfully while nothing ever
  // reached the guest — the same class of bug just hit on SMS.
  if (isProductionRuntime()) return new UnconfiguredWhatsAppProvider();
  return new MockWhatsAppProvider();
}

export function getEmailProvider(): MessageChannelProvider {
  if (!isFresh(emailCache)) emailCache = { provider: buildEmail(), at: Date.now() };
  return emailCache.provider;
}

export function getSmsProvider(): MessageChannelProvider {
  if (!isFresh(smsCache)) smsCache = { provider: buildSms(), at: Date.now() };
  return smsCache.provider;
}

export function getWhatsAppProvider(): MessageChannelProvider {
  if (!isFresh(whatsappCache)) whatsappCache = { provider: buildWhatsApp(), at: Date.now() };
  return whatsappCache.provider;
}

/**
 * Resolve the WhatsApp provider taking runtime DB settings into account.
 * When an admin has configured + enabled a WhatsApp Business provider
 * (Meta Cloud / Twilio / 360dialog) in Settings, that wins over env; otherwise
 * we fall back to the env-based resolution (wwebjs gateway or mock).
 * Not cached — credentials can change at any time from the dashboard.
 */
export async function resolveWhatsAppProvider(): Promise<MessageChannelProvider> {
  try {
    const cfg = await resolveWhatsAppConfig();
    if (cfg.enabled && cfg.complete && cfg.provider) {
      if (cfg.provider === 'meta_cloud' && cfg.meta.phoneNumberId && cfg.meta.accessToken) {
        return new MetaCloudWhatsAppProvider({
          phoneNumberId: cfg.meta.phoneNumberId,
          accessToken: cfg.meta.accessToken,
        });
      }
      if (
        cfg.provider === 'twilio' &&
        cfg.twilio.accountSid &&
        cfg.twilio.authToken &&
        cfg.twilio.fromNumber
      ) {
        return new TwilioWhatsAppProvider({
          accountSid: cfg.twilio.accountSid,
          authToken: cfg.twilio.authToken,
          fromNumber: cfg.twilio.fromNumber,
        });
      }
      if (cfg.provider === 'dialog360' && cfg.dialog360.apiKey) {
        return new Dialog360WhatsAppProvider({ apiKey: cfg.dialog360.apiKey });
      }
      if (cfg.provider === 'waslatech' && cfg.waslatech.deviceId && cfg.waslatech.deviceToken) {
        return new WaslaTechWhatsAppProvider({
          apiBase: process.env.WASLATECH_API_BASE || WASLATECH_DEFAULT_BASE,
          deviceId: cfg.waslatech.deviceId,
          deviceToken: cfg.waslatech.deviceToken,
        });
      }
    }
  } catch (err) {
    console.warn('[messages] resolveWhatsAppProvider failed; using env/mock.', err);
  }
  return getWhatsAppProvider();
}

/**
 * Fails loudly instead of silently mocking. Returned by resolveEmailProvider()
 * in production whenever no real email provider resolves — so a missing
 * config surfaces as a failed `messages` row and a clear error to the caller,
 * instead of a `messages` row indistinguishable from a real send.
 */
export class UnconfiguredEmailProvider implements MessageChannelProvider {
  readonly channel = 'email' as const;
  readonly name = 'unconfigured';
  readonly live = false;

  async send(_input: SendMessageInput): Promise<SendMessageResult> {
    return { ok: false, error: 'email_not_configured' };
  }
}

/**
 * Resolve the email provider taking runtime DB settings into account.
 * When an admin has configured + saved real email credentials (Resend or
 * SMTP) in Settings, that wins over env; otherwise falls back to the
 * env-based resolution.
 *
 * In production, if nothing resolves to a real provider, this returns
 * UnconfiguredEmailProvider (fail loud) instead of the mock provider — an
 * unconfigured mailer must never look like a successful send. Outside
 * production the existing mock fallback is kept so local dev is unaffected.
 *
 * Not cached — credentials can change at any time from the dashboard.
 */
export async function resolveEmailProvider(): Promise<MessageChannelProvider> {
  try {
    const cfg = await resolveEmailConfig();
    if (cfg.complete && cfg.provider === 'resend' && cfg.resend.apiKey) {
      return new ResendEmailProvider({
        apiKey: cfg.resend.apiKey,
        from: cfg.from ?? 'VIORA <onboarding@resend.dev>',
      });
    }
    if (
      cfg.complete &&
      cfg.provider === 'smtp' &&
      cfg.smtp.host &&
      cfg.smtp.user &&
      cfg.smtp.password
    ) {
      return new SmtpEmailProvider({
        host: cfg.smtp.host,
        port: cfg.smtp.port,
        user: cfg.smtp.user,
        password: cfg.smtp.password,
        secure: cfg.smtp.secure,
        from: cfg.from ?? cfg.smtp.user,
      });
    }
  } catch (err) {
    console.warn('[messages] resolveEmailProvider failed; falling back.', err);
  }

  if (isProductionRuntime()) return new UnconfiguredEmailProvider();
  return getEmailProvider();
}

/** Resolve the provider for a given channel. */
export function getMessageProvider(
  channel: MessageChannel,
): MessageChannelProvider {
  if (channel === 'email') return getEmailProvider();
  if (channel === 'whatsapp') return getWhatsAppProvider();
  return getSmsProvider();
}

/** True when no real provider is wired on any channel (pure simulation mode). */
export function isMockMessaging(): boolean {
  return (
    !getEmailProvider().live &&
    !getSmsProvider().live &&
    !getWhatsAppProvider().live
  );
}

/**
 * Snapshot of which providers are active (for the status endpoint / UI
 * badge). Email is resolved through resolveEmailProvider() (DB override >
 * env, fail-loud in production) so this reflects the same provider that
 * would actually be used to send — not the stale env-only registry.
 */
export async function messageProviderStatus() {
  const email = await resolveEmailProvider();
  const sms = getSmsProvider();
  const whatsapp = getWhatsAppProvider();
  return {
    email: { provider: email.name, live: email.live },
    sms: { provider: sms.name, live: sms.live },
    whatsapp: { provider: whatsapp.name, live: whatsapp.live },
    live: email.live || sms.live || whatsapp.live,
  };
}

/**
 * Force-clear the cached providers so the next call rebuilds from the
 * current env immediately, instead of waiting out PROVIDER_CACHE_TTL_MS.
 * Used by tests and available for an admin "reload providers" action.
 */
export function __resetMessageProviderCache(): void {
  emailCache = null;
  smsCache = null;
  whatsappCache = null;
}
