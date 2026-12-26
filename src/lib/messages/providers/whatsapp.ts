// VIORA — WhatsApp providers (mock + wwebjs gateway + WaslaTech)
//
// Implementations behind the same MessageChannelProvider contract:
//
//   • MockWhatsAppProvider — logs the message, never sends. Used in dev/sandbox
//     or whenever the gateway isn't configured (safe default).
//
//   • WwebjsWhatsAppProvider — talks to the standalone whatsapp-web.js gateway
//     (see /whatsapp-service) over HTTP. Selected when
//     MESSAGE_WHATSAPP_PROVIDER=wwebjs and WHATSAPP_SERVICE_URL is set.
//
//   • WaslaTechWhatsAppProvider — hosted equivalent of the above (same
//     QR-pairing / device-session model, just run by WaslaTech instead of
//     self-hosted). Selected when MESSAGE_WHATSAPP_PROVIDER=waslatech and
//     WASLATECH_DEVICE_ID / WASLATECH_DEVICE_TOKEN are set.
//     Docs: https://docs.waslatech.io/api/
//
// When VIORA later switches to the official WhatsApp Business Cloud API, we add
// a third provider here and flip an env var — no changes elsewhere.

import { randomBytes } from 'crypto';
import type {
  MessageChannelProvider,
  SendMessageInput,
  SendMessageResult,
} from '../types';
import { toDialingDigits } from '@/lib/phone';

function mockId(prefix: string): string {
  return `${prefix}-${randomBytes(8).toString('hex')}`;
}

/** Dev/sandbox WhatsApp provider — logs only, reports success. */
export class MockWhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'mock';
  readonly live = false;

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    console.log(`\n[MSG][DEV][whatsapp] to=${input.to}\n${input.body}\n`);
    return { ok: true, providerId: mockId('mock-wa') };
  }
}

export interface WwebjsConfig {
  /** Base URL of the WhatsApp gateway service, e.g. http://localhost:4500. */
  baseUrl: string;
  /** Shared bearer token the gateway expects (optional in dev). */
  token?: string;
}

/** Read the wwebjs gateway config; null when not configured (enables fallback). */
export function readWwebjsConfig(): WwebjsConfig | null {
  const baseUrl = process.env.WHATSAPP_SERVICE_URL;
  if (!baseUrl) return null;
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    token: process.env.WHATSAPP_SERVICE_TOKEN || undefined,
  };
}

/**
 * Real WhatsApp provider backed by the whatsapp-web.js gateway service.
 * It POSTs to /send; the gateway handles number normalisation, the
 * is-on-WhatsApp check, and the actual send.
 */
export class WwebjsWhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'wwebjs';
  readonly live = true;

  constructor(private readonly cfg: WwebjsConfig) {}

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.cfg.token ? { Authorization: `Bearer ${this.cfg.token}` } : {}),
    };
  }

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    try {
      const res = await fetch(`${this.cfg.baseUrl}/send`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ to: input.to, body: input.body }),
        // Keep the request snappy; sending via the browser is usually <2s.
        signal: AbortSignal.timeout(20_000),
      });

      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; providerId?: string; error?: string }
        | null;

      if (!res.ok || !json?.ok) {
        return {
          ok: false,
          error: json?.error ? `wwebjs:${json.error}` : `wwebjs_${res.status}`,
        };
      }
      return { ok: true, providerId: json.providerId ?? undefined };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'wwebjs_error',
      };
    }
  }

  /** Gateway connection status (for the dashboard panel / status endpoint). */
  async getGatewayStatus(): Promise<{
    reachable: boolean;
    status?: string;
    ready?: boolean;
    info?: unknown;
    qr?: string | null;
  }> {
    try {
      const res = await fetch(`${this.cfg.baseUrl}/status`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return { reachable: false };
      const json = (await res.json().catch(() => null)) as {
        status?: string;
        ready?: boolean;
        info?: unknown;
        qr?: string | null;
      } | null;
      return {
        reachable: true,
        status: json?.status,
        ready: json?.ready,
        info: json?.info,
        qr: json?.qr ?? null,
      };
    } catch {
      return { reachable: false };
    }
  }
}

// ---------------------------------------------------------------------------
// WaslaTech — hosted whatsapp-web.js-style gateway (QR-paired device)
// ---------------------------------------------------------------------------

export interface WaslaTechConfig {
  /** API base, e.g. https://api.waslatech.io. */
  apiBase: string;
  /** The paired device id (from the WaslaTech dashboard / Add Device call). */
  deviceId: string;
  /** Per-device API token issued alongside the device id. */
  deviceToken: string;
}

export const WASLATECH_DEFAULT_BASE = 'https://api.waslatech.io';

/** Read WaslaTech config; null when not configured (enables the fallback). */
export function readWaslaTechConfig(): WaslaTechConfig | null {
  const deviceId = (process.env.WASLATECH_DEVICE_ID || '').trim();
  const deviceToken = (process.env.WASLATECH_DEVICE_TOKEN || '').trim();
  if (!deviceId || !deviceToken) return null;
  return {
    apiBase: (process.env.WASLATECH_API_BASE || WASLATECH_DEFAULT_BASE).replace(/\/+$/, ''),
    deviceId,
    deviceToken,
  };
}

interface WaslaTechErrorPayload {
  status?: number;
  errorCode?: string | number;
  message?: string;
}

function waslatechError(payload: WaslaTechErrorPayload | null): string | null {
  if (!payload?.message) return null;
  return payload.errorCode ? `${payload.errorCode}: ${payload.message}` : payload.message;
}

/**
 * Phone number -> WhatsApp id (wid). WaslaTech follows the whatsapp-web.js
 * convention: bare digits (with country code, no '+') + '@c.us'.
 *
 * The country code is not optional here: this used to strip non-digits and
 * nothing else, so a number stored as '05…' produced '0501234567@c.us', which
 * is not a real wid — the message was accepted by us and never delivered.
 */
export function toWaslaTechWid(raw: string): string {
  return `${toDialingDigits(raw)}@c.us`;
}

/**
 * Real WhatsApp provider backed by WaslaTech's hosted device gateway. Same
 * shape as the wwebjs gateway (QR pairing, per-device session) but WaslaTech
 * runs the browser session for you — no /whatsapp-service to operate.
 */
export class WaslaTechWhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'waslatech';
  readonly live = true;

  constructor(private readonly cfg: WaslaTechConfig) {}

  private headers(): Record<string, string> {
    const basic = Buffer.from(`${this.cfg.deviceId}:${this.cfg.deviceToken}`).toString('base64');
    return {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    // Same guard the SMS provider has: no digits, no send. Without this a
    // blank stored number produces the well-formed-looking but undeliverable
    // wid '@c.us', burning a live API call and landing a vendor-specific HTTP
    // error on the message row instead of the real, cheap cause.
    const dest = toWaslaTechWid(input.to);
    if (dest === '@c.us') return { ok: false, error: 'invalid_destination' };
    try {
      const res = await fetch(
        `${this.cfg.apiBase}/devices/${this.cfg.deviceId}/messages/text`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({ to: dest, text: input.body }),
          signal: AbortSignal.timeout(20_000),
        },
      );
      const json = (await res.json().catch(() => null)) as
        | { qId?: string; jobId?: string }
        | WaslaTechErrorPayload
        | null;

      if (!res.ok) {
        const detail = waslatechError(json as WaslaTechErrorPayload) || `http_${res.status}`;
        return { ok: false, error: `waslatech_${res.status}: ${detail}`.slice(0, 200) };
      }
      // API returns { qId, jobId } — use qId as the message identifier.
      return { ok: true, providerId: (json as { qId?: string } | null)?.qId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'waslatech_error' };
    }
  }

  /**
   * Start the WaslaTech device session. Must be called before fetching a QR
   * code. NOTE: the endpoint requires Content-Type + a body (even `{}`) —
   * omitting the body returns 400. This is a WaslaTech API quirk.
   */
  async startDevice(): Promise<boolean> {
    try {
      const res = await fetch(`${this.cfg.apiBase}/devices/${this.cfg.deviceId}/start`, {
        method: 'POST',
        headers: this.headers(),
        body: '{}',
        signal: AbortSignal.timeout(10_000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Reset (unpair) the WaslaTech device. Clears the current WhatsApp session
   * so the next `getGatewayStatus()` call issues a fresh QR — used to let an
   * admin re-pair the device to a different phone number.
   */
  async resetDevice(): Promise<boolean> {
    try {
      const res = await fetch(`${this.cfg.apiBase}/devices/${this.cfg.deviceId}/reset`, {
        method: 'POST',
        headers: this.headers(),
        body: '{}',
        signal: AbortSignal.timeout(10_000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Device connection status (for the dashboard panel / status endpoint). */
  async getGatewayStatus(): Promise<{
    reachable: boolean;
    status?: string;
    ready?: boolean;
    info?: unknown;
    qr?: string | null;
  }> {
    try {
      const res = await fetch(`${this.cfg.apiBase}/devices/${this.cfg.deviceId}/info`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        // 404/503 still means the API answered — just not paired/ready yet.
        return { reachable: true, status: `http_${res.status}`, ready: false };
      }
      const info = (await res.json().catch(() => null)) as {
        deviceStatus?: string;
        clientStatus?: string;
        meta?: unknown;
      } | null;
      const ready = info?.clientStatus === 'authorized';
      return {
        reachable: true,
        status: info?.clientStatus ?? info?.deviceStatus ?? 'unknown',
        ready,
        info: info?.meta ?? null,
        qr: ready ? null : await this.fetchQr(),
      };
    } catch {
      return { reachable: false };
    }
  }

  /**
   * Best-effort QR fetch for pairing. WaslaTech's OpenAPI spec leaves the 200
   * response body untyped, so we handle both an image response and a JSON
   * envelope defensively rather than assume one shape.
   */
  private async fetchQr(): Promise<string | null> {
    try {
      const res = await fetch(`${this.cfg.apiBase}/devices/${this.cfg.deviceId}/qrimg`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.startsWith('image/')) {
        const buf = Buffer.from(await res.arrayBuffer());
        return `data:${contentType};base64,${buf.toString('base64')}`;
      }
      const json = (await res.json().catch(() => null)) as
        | { qr?: string; qrImage?: string; image?: string; data?: string }
        | null;
      return json?.qr || json?.qrImage || json?.image || json?.data || null;
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------------------
// WhatsApp Business API providers (Meta Cloud / Twilio / 360dialog)
//
// These talk to the official WhatsApp Business Platform through one of the
// supported gateways. The admin picks the provider and enters credentials in
// Settings (stored in app_settings); the registry then activates the matching
// provider below. Each sends a plain-text session message via the vendor's
// REST API and normalises the recipient to E.164 digits.
// ---------------------------------------------------------------------------

/**
 * Normalise a phone number to bare digits (E.164 without the leading +).
 * A local '05…' resolves to its country code rather than being sent as-is.
 */
function normalizeMsisdn(raw: string): string {
  return toDialingDigits(raw);
}

// --- Meta WhatsApp Cloud API -----------------------------------------------

export interface MetaCloudConfig {
  /** Phone number ID from the Meta app (WhatsApp > API Setup). */
  phoneNumberId: string;
  /** Permanent/system-user access token. */
  accessToken: string;
  /** Graph API version, e.g. 'v21.0' (defaults applied by the resolver). */
  apiVersion?: string;
}

export class MetaCloudWhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'meta_cloud';
  readonly live = true;

  constructor(private readonly cfg: MetaCloudConfig) {}

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    // Same guard the SMS provider has: no digits, no send — a blank stored
    // number would otherwise burn a live API call to be told '' isn't a
    // recipient, instead of failing cheaply and clearly right here.
    const to = normalizeMsisdn(input.to);
    if (!to) return { ok: false, error: 'invalid_destination' };
    const version = this.cfg.apiVersion || 'v21.0';
    const url = `https://graph.facebook.com/${version}/${this.cfg.phoneNumberId}/messages`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.cfg.accessToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'text',
          text: { preview_url: false, body: input.body },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const json = (await res.json().catch(() => null)) as
        | { messages?: { id?: string }[]; error?: { message?: string } }
        | null;
      if (!res.ok || json?.error) {
        return {
          ok: false,
          error: json?.error?.message
            ? `meta:${json.error.message}`
            : `meta_http_${res.status}`,
        };
      }
      return { ok: true, providerId: json?.messages?.[0]?.id ?? undefined };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'meta_error' };
    }
  }
}

// --- Twilio WhatsApp --------------------------------------------------------

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  /** Sender in WhatsApp format, e.g. 'whatsapp:+14155238886'. */
  fromNumber: string;
}

export class TwilioWhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'twilio';
  readonly live = true;

  constructor(private readonly cfg: TwilioConfig) {}

  private fromValue(): string {
    const f = this.cfg.fromNumber.trim();
    return f.startsWith('whatsapp:') ? f : `whatsapp:+${normalizeMsisdn(f)}`;
  }

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    // Same guard the SMS provider has: no digits, no send.
    const to = normalizeMsisdn(input.to);
    if (!to) return { ok: false, error: 'invalid_destination' };
    const url = `https://api.twilio.com/2010-04-01/Accounts/${this.cfg.accountSid}/Messages.json`;
    const auth = Buffer.from(`${this.cfg.accountSid}:${this.cfg.authToken}`).toString('base64');
    const form = new URLSearchParams({
      From: this.fromValue(),
      To: `whatsapp:+${to}`,
      Body: input.body,
    });
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${auth}`,
        },
        body: form.toString(),
        signal: AbortSignal.timeout(20_000),
      });
      const json = (await res.json().catch(() => null)) as
        | { sid?: string; message?: string; code?: number }
        | null;
      if (!res.ok || !json?.sid) {
        return {
          ok: false,
          error: json?.message ? `twilio:${json.message}` : `twilio_http_${res.status}`,
        };
      }
      return { ok: true, providerId: json.sid };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'twilio_error' };
    }
  }
}

// --- 360dialog WhatsApp -----------------------------------------------------

export interface Dialog360Config {
  apiKey: string;
  /** API base, e.g. 'https://waba-v2.360dialog.io' (default applied by resolver). */
  baseUrl?: string;
}

export class Dialog360WhatsAppProvider implements MessageChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'dialog360';
  readonly live = true;

  constructor(private readonly cfg: Dialog360Config) {}

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    // Same guard the SMS provider has: no digits, no send.
    const to = normalizeMsisdn(input.to);
    if (!to) return { ok: false, error: 'invalid_destination' };
    const base = (this.cfg.baseUrl || 'https://waba-v2.360dialog.io').replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'D360-API-KEY': this.cfg.apiKey,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'text',
          text: { body: input.body },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const json = (await res.json().catch(() => null)) as
        | { messages?: { id?: string }[]; error?: { message?: string }; errors?: { detail?: string }[] }
        | null;
      if (!res.ok) {
        const msg =
          json?.error?.message || json?.errors?.[0]?.detail || `dialog360_http_${res.status}`;
        return { ok: false, error: `dialog360:${msg}` };
      }
      return { ok: true, providerId: json?.messages?.[0]?.id ?? undefined };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'dialog360_error' };
    }
  }
}
