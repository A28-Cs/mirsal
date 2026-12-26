// VIORA — runtime app settings (DB-backed key/value with a tiny in-process cache).
//
// These are settings an admin can flip from the dashboard WITHOUT a redeploy.
// They are stored in the `app_settings` table. Each getter resolves with the
// precedence:  DB override  >  environment default  >  hard-coded default.
//
// A small time-boxed cache avoids a DB round-trip on every request (the login
// path reads the OTP mode on each attempt). The cache is invalidated on write.

import { prisma } from '@/lib/prisma';
import { toMd5, type TtlockConfig } from '@/lib/locks/providers/ttlock-auth';
import { isSecretKey, allSettingSpecs, type SettingGroup } from '@/lib/settings/registry';
import {
  seal,
  open as openSecret,
  isEncryptionConfigured,
  EncryptionUnavailableError,
} from '@/lib/settings/secret-box';

export { EncryptionUnavailableError };

/** Known setting keys (add new runtime toggles here). */
export const SETTING_KEYS = {
  /** 'true' | 'false' — when true, login uses the fixed dev code and skips email. */
  otpDevMode: 'otp_dev_mode',

  // --- Channel Manager (Channex) ---
  /** 'true' | 'false' — master switch to activate the real Channex integration. */
  channexEnabled: 'channex_enabled',
  /** Channex REST API base URL (e.g. https://staging.channex.io/api/v1). */
  channexApiUrl: 'channex_api_url',
  /** Channex user API key (secret). */
  channexApiKey: 'channex_api_key',
  /** Channex property id that VIORA listings are created under. */
  channexPropertyId: 'channex_property_id',

  // --- WhatsApp Business ---
  /** 'true' | 'false' — master switch to activate a live WhatsApp provider. */
  whatsappEnabled: 'whatsapp_enabled',
  /** Selected provider: 'meta_cloud' | 'twilio' | 'dialog360'. */
  whatsappProvider: 'whatsapp_provider',
  // Meta Cloud
  whatsappMetaPhoneId: 'whatsapp_meta_phone_id',
  whatsappMetaToken: 'whatsapp_meta_token',
  // Twilio
  whatsappTwilioSid: 'whatsapp_twilio_sid',
  whatsappTwilioToken: 'whatsapp_twilio_token',
  whatsappTwilioFrom: 'whatsapp_twilio_from',
  // 360dialog
  whatsappDialog360Key: 'whatsapp_dialog360_key',
  // WaslaTech (hosted whatsapp-web.js-style gateway, QR-paired device)
  whatsappWaslatechDeviceId: 'whatsapp_waslatech_device_id',
  whatsappWaslatechDeviceToken: 'whatsapp_waslatech_device_token',

  // --- Smart Locks (TTLock) ---
  /** 'true' | 'false' — master switch to activate the real TTLock integration. */
  ttlockEnabled: 'ttlock_enabled',
  /** TTLock application client id. */
  ttlockClientId: 'ttlock_client_id',
  /** TTLock application client secret (secret). */
  ttlockClientSecret: 'ttlock_client_secret',
  /** TTLock app-user account username (owns the locks). */
  ttlockUsername: 'ttlock_username',
  /** TTLock app-user password — stored md5-hashed (secret). */
  ttlockPassword: 'ttlock_password',
  /** Optional TTLock API base (defaults to https://euapi.ttlock.com). */
  ttlockApiBase: 'ttlock_api_base',

  // --- Finance ---
  /** Platform default administrative fee rate (percent, e.g. '4'). See
   *  src/lib/finance/admin-fee.ts for the full resolution precedence. */
  adminFeeRate: 'admin_fee_rate',

  // --- Outbound email (OTP + notifications) ---
  /** Selected provider: 'resend' | 'smtp'. */
  emailProvider: 'email_provider',
  /** From header, e.g. "VIORA <no-reply@viora.sa>". */
  emailFrom: 'email_from',
  /** Resend API key (secret). */
  emailResendApiKey: 'email_resend_api_key',
  // SMTP
  emailSmtpHost: 'email_smtp_host',
  emailSmtpPort: 'email_smtp_port',
  emailSmtpUser: 'email_smtp_user',
  /** SMTP password (secret). */
  emailSmtpPassword: 'email_smtp_password',
  /** 'true' | 'false' — implicit TLS (auto-true on port 465). */
  emailSmtpSecure: 'email_smtp_secure',

  // --- Payments (Tap) ---
  /** 'true' | 'false' — master switch to activate the real payment gateway. */
  paymentsEnabled: 'payments_enabled',
  /** Selected provider: 'tap' (only real gateway today). */
  paymentsProvider: 'payments_provider',
  /** Tap secret key, sk_test_* or sk_live_* (secret). */
  paymentsTapSecretKey: 'payments_tap_secret_key',
  /** Link flavour: 'charge' (default) | 'invoice'. */
  paymentsTapMode: 'payments_tap_mode',
  /** Optional Tap API base (defaults to https://api.tap.company/v2). */
  paymentsTapApiBase: 'payments_tap_api_base',
  /** Optional merchant id from the Tap dashboard. */
  paymentsTapMerchantId: 'payments_tap_merchant_id',
} as const;

const CACHE_TTL_MS = 5_000;

type CacheEntry = { value: string | null; at: number };
const cache = new Map<string, CacheEntry>();

/**
 * Secret keys whose most recent decrypt attempt failed, and why. Populated
 * by `getSetting()`, read by `describeSettings()`. This is DELIBERATELY kept
 * separate from the cached value/`null` above: a decrypt failure and "this
 * key has no row" must never be indistinguishable to a caller, or a
 * misconfigured SETTINGS_ENCRYPTION_KEY silently looks like "not configured"
 * instead of "configured but unreadable" — the exact failure mode that
 * motivated adding this diagnostic in the first place.
 */
const decryptFailures = new Map<string, 'no_key' | 'bad_key' | 'corrupt'>();

/**
 * Read a raw setting value from DB (with cache). Returns null if unset (or,
 * for a secret key, if it exists but couldn't be decrypted — check
 * `describeSettings()` / the `decryptFailures` map to tell those apart).
 *
 * Secret-typed keys (per `isSecretKey()`) are transparently decrypted here;
 * the cache holds the DECRYPTED plaintext, not the stored ciphertext, so
 * every other resolver in this file can keep treating `getSetting()` as "the
 * effective string value" without knowing about encryption at all.
 */
export async function getSetting(key: string): Promise<string | null> {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  let raw: string | null = null;
  try {
    const row = await prisma.appSetting.findUnique({ where: { key } });
    raw = row?.value ?? null;
  } catch {
    // DB unreachable — fall back to "unset" so env defaults take over.
    raw = null;
  }

  let value = raw;
  if (raw !== null && isSecretKey(key)) {
    const result = openSecret(raw);
    if (result.error) {
      decryptFailures.set(key, result.error);
      value = null; // falls through to the env default in every resolver
    } else {
      decryptFailures.delete(key);
      value = result.value;
    }
  } else if (raw === null) {
    decryptFailures.delete(key);
  }

  cache.set(key, { value, at: Date.now() });
  return value;
}

/**
 * Upsert a setting value and invalidate its cache entry.
 *
 * Secret-typed keys are sealed (AES-256-GCM, see secret-box.ts) before being
 * written, using an explicit `SETTINGS_ENCRYPTION_KEY` if set, or otherwise a
 * key derived from `DATABASE_URL` (which every deployment already has — no
 * extra setup needed). In production, if NEITHER is available (only possible
 * when `DATABASE_URL` itself is unset), this throws `EncryptionUnavailableError`
 * rather than ever writing a secret to `app_settings` in plaintext. Outside
 * production (dev/test) it stores plaintext if no key is available, so local
 * workflows keep working — `getSetting()`/`open()` read plaintext rows
 * transparently either way.
 */
export async function setSetting(
  key: string,
  value: string,
  updatedBy?: string | null,
): Promise<void> {
  let stored = value;
  if (isSecretKey(key)) {
    if (isEncryptionConfigured()) {
      stored = seal(value);
    } else if (isProductionRuntime()) {
      throw new EncryptionUnavailableError();
    }
  }

  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: stored, updatedBy: updatedBy ?? null },
    update: { value: stored, updatedBy: updatedBy ?? null },
  });
  decryptFailures.delete(key);
  // Cache the plaintext (not `stored`) — same rule as getSetting().
  cache.set(key, { value, at: Date.now() });
}

/** Delete a setting row so the key falls back to its env default. No-op if unset. */
export async function clearSetting(key: string): Promise<void> {
  await prisma.appSetting.deleteMany({ where: { key } });
  decryptFailures.delete(key);
  cache.set(key, { value: null, at: Date.now() });
}

/** Delete several setting rows at once. See `clearSetting()`. */
export async function clearSettings(keys: string[]): Promise<void> {
  await Promise.all(keys.map((key) => clearSetting(key)));
}

/**
 * Clear the in-process settings cache. Exposed primarily for tests (so each
 * case starts from a clean slate) and for any admin flow that needs settings
 * to be re-read immediately rather than waiting out the 5s TTL.
 */
export function __resetSettingsCache(): void {
  cache.clear();
  decryptFailures.clear();
}

// ---------------------------------------------------------------------------
// Diagnostics — one generic view over every registered setting
// ---------------------------------------------------------------------------

export interface SettingDiagnostic {
  key: string;
  group: SettingGroup;
  label: string;
  /** Where the effective value is currently coming from. */
  source: 'db' | 'env' | 'unset';
  /** True if a DB row exists OR an env fallback is set. */
  set: boolean;
  secret: boolean;
  /** Masked for secrets, full value for everything else. Null when unset/unreadable. */
  masked: string | null;
  /** The primary env var name this key falls back to, if any. */
  envVar: string | null;
  /** True when a DB row exists AND an env fallback is also set (DB is shadowing env). */
  envAlsoSet: boolean;
  /** True when a DB row exists but couldn't be decrypted (bad/missing key). */
  decryptError: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

function maskValue(v: string): string {
  if (v.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, v.length - 4))}${v.slice(-4)}`;
}

/**
 * One diagnostic row per registered setting (see `SETTING_SPECS`), covering
 * every DB-backed integration at once. This is the screen that would have
 * caught the OTP-email bug that motivated building this: instead of an OTP
 * request silently reporting success while nothing sends, an admin can see
 * "email: source=env, provider=unset" before a user ever hits it.
 */
export async function describeSettings(): Promise<SettingDiagnostic[]> {
  const specs = allSettingSpecs();
  const rows = await prisma.appSetting.findMany({
    where: { key: { in: specs.map((s) => s.key) } },
  });
  const rowByKey = new Map(rows.map((r) => [r.key, r]));

  const results: SettingDiagnostic[] = [];
  for (const s of specs) {
    const row = rowByKey.get(s.key);
    const decrypted = await getSetting(s.key);
    const decryptError = s.kind === 'secret' && decryptFailures.has(s.key);
    const envIsSet = s.env.some((name) => Boolean(process.env[name]));

    let source: SettingDiagnostic['source'];
    if (row) source = 'db';
    else if (envIsSet) source = 'env';
    else source = 'unset';

    results.push({
      key: s.key,
      group: s.group,
      label: s.label,
      source,
      set: Boolean(row) || envIsSet,
      secret: s.kind === 'secret',
      masked: decrypted ? (s.kind === 'secret' ? maskValue(decrypted) : decrypted) : null,
      envVar: s.env[0] ?? null,
      envAlsoSet: Boolean(row) && envIsSet,
      decryptError,
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// OTP dev-mode resolution
// ---------------------------------------------------------------------------

/**
 * True when running as an actual production deployment (set automatically by
 * `next start`, the Docker image, and Vercel — never needs manual setup).
 * OTP dev mode is hard-locked off whenever this is true; see `isOtpDevMode()`.
 */
export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

/**
 * The environment default for OTP dev mode. Fail-closed: it must be turned on
 * explicitly with OTP_DEV_MODE=true, and production always resolves to false
 * regardless of the env var (belt-and-braces alongside the isOtpDevMode() lock).
 */
export function otpDevModeEnvDefault(): boolean {
  if (isProductionRuntime()) return false;
  return (process.env.OTP_DEV_MODE ?? 'false').toLowerCase() === 'true';
}

/**
 * Effective OTP dev mode: a DB override (set by an admin) wins over the env
 * default. When no override is stored we fall back to the env default.
 *
 * HARD LOCK: in production this always returns false, before the DB override
 * is even read. A stray `otp_dev_mode=true` row in app_settings (e.g. left
 * over from an admin toggling the dashboard switch) must never be able to
 * put live login into fixed-code mode.
 */
export async function isOtpDevMode(): Promise<boolean> {
  if (isProductionRuntime()) return false;
  const override = await getSetting(SETTING_KEYS.otpDevMode);
  if (override === 'true') return true;
  if (override === 'false') return false;
  return otpDevModeEnvDefault();
}

/** Persist the admin's OTP dev-mode choice. */
export async function setOtpDevMode(
  enabled: boolean,
  updatedBy?: string | null,
): Promise<void> {
  await setSetting(SETTING_KEYS.otpDevMode, enabled ? 'true' : 'false', updatedBy);
}

// ---------------------------------------------------------------------------
// Channex (Channel Manager) resolution — DB override > env default
// ---------------------------------------------------------------------------

export interface ChannexResolvedConfig {
  /** Whether the admin explicitly enabled the live Channex integration. */
  enabled: boolean;
  baseUrl: string | null;
  apiKey: string | null;
  propertyId: string | null;
  /** true when all mandatory fields (baseUrl + apiKey) are present. */
  complete: boolean;
  /** Where the effective values came from: 'db' when any DB override exists. */
  source: 'db' | 'env' | 'none';
}

/**
 * Resolve the effective Channex configuration.
 * Precedence per-field: DB override (app_settings) > environment variable.
 * The integration is "active" only when `enabled` is true AND `complete`.
 */
export async function resolveChannexConfig(): Promise<ChannexResolvedConfig> {
  const [dbEnabled, dbUrl, dbKey, dbProp] = await Promise.all([
    getSetting(SETTING_KEYS.channexEnabled),
    getSetting(SETTING_KEYS.channexApiUrl),
    getSetting(SETTING_KEYS.channexApiKey),
    getSetting(SETTING_KEYS.channexPropertyId),
  ]);

  const hasDbOverride =
    dbEnabled !== null || dbUrl !== null || dbKey !== null || dbProp !== null;

  const envUrl = process.env.CHANNEX_API_URL ?? null;
  const envKey = process.env.CHANNEX_API_KEY ?? null;
  const envProp = process.env.CHANNEX_PROPERTY_ID ?? null;
  const envEnabled = (process.env.CHANNEL_MANAGER_PROVIDER || '').toLowerCase() === 'channex';

  const baseUrlRaw = dbUrl ?? envUrl;
  const baseUrl = baseUrlRaw ? baseUrlRaw.replace(/\/+$/, '') : null;
  const apiKey = dbKey ?? envKey;
  const propertyId = dbProp ?? envProp;

  // Enabled: explicit DB override wins; otherwise env provider selection.
  let enabled: boolean;
  if (dbEnabled === 'true') enabled = true;
  else if (dbEnabled === 'false') enabled = false;
  else enabled = envEnabled;

  const complete = Boolean(baseUrl && apiKey);

  return {
    enabled,
    baseUrl,
    apiKey,
    propertyId,
    complete,
    source: hasDbOverride ? 'db' : baseUrl || apiKey ? 'env' : 'none',
  };
}

/** Persist Channex configuration fields (only provided keys are written). */
const CHANNEX_FIELD_KEYS = {
  enabled: SETTING_KEYS.channexEnabled,
  baseUrl: SETTING_KEYS.channexApiUrl,
  apiKey: SETTING_KEYS.channexApiKey,
  propertyId: SETTING_KEYS.channexPropertyId,
} as const;

export async function setChannexConfig(
  input: {
    enabled?: boolean;
    baseUrl?: string;
    apiKey?: string;
    propertyId?: string;
    /** Field names to delete back to their env default. See clearSetting(). */
    reset?: Array<keyof typeof CHANNEX_FIELD_KEYS>;
  },
  updatedBy?: string | null,
): Promise<void> {
  if (input.reset?.length) {
    await clearSettings(input.reset.map((f) => CHANNEX_FIELD_KEYS[f]));
  }

  const writes: Promise<void>[] = [];
  if (typeof input.enabled === 'boolean') {
    writes.push(setSetting(SETTING_KEYS.channexEnabled, input.enabled ? 'true' : 'false', updatedBy));
  }
  if (typeof input.baseUrl === 'string') {
    writes.push(setSetting(SETTING_KEYS.channexApiUrl, input.baseUrl.trim(), updatedBy));
  }
  if (typeof input.apiKey === 'string') {
    writes.push(setSetting(SETTING_KEYS.channexApiKey, input.apiKey.trim(), updatedBy));
  }
  if (typeof input.propertyId === 'string') {
    writes.push(setSetting(SETTING_KEYS.channexPropertyId, input.propertyId.trim(), updatedBy));
  }
  await Promise.all(writes);
}

// ---------------------------------------------------------------------------
// WhatsApp Business resolution — DB override > env default
// ---------------------------------------------------------------------------

export type WhatsAppProviderKind = 'meta_cloud' | 'twilio' | 'dialog360' | 'waslatech';

export interface WhatsAppResolvedConfig {
  enabled: boolean;
  provider: WhatsAppProviderKind | null;
  meta: { phoneNumberId: string | null; accessToken: string | null };
  twilio: { accountSid: string | null; authToken: string | null; fromNumber: string | null };
  dialog360: { apiKey: string | null };
  waslatech: { deviceId: string | null; deviceToken: string | null };
  /** true when the selected provider has all its mandatory fields present. */
  complete: boolean;
  source: 'db' | 'env' | 'none';
}

function isWhatsAppProvider(v: string | null): v is WhatsAppProviderKind {
  return v === 'meta_cloud' || v === 'twilio' || v === 'dialog360' || v === 'waslatech';
}

/** Resolve the effective WhatsApp configuration (DB override > env). */
export async function resolveWhatsAppConfig(): Promise<WhatsAppResolvedConfig> {
  const [
    dbEnabled,
    dbProvider,
    metaPhone,
    metaToken,
    twilioSid,
    twilioToken,
    twilioFrom,
    dialogKey,
    waslatechDeviceId,
    waslatechDeviceToken,
  ] = await Promise.all([
    getSetting(SETTING_KEYS.whatsappEnabled),
    getSetting(SETTING_KEYS.whatsappProvider),
    getSetting(SETTING_KEYS.whatsappMetaPhoneId),
    getSetting(SETTING_KEYS.whatsappMetaToken),
    getSetting(SETTING_KEYS.whatsappTwilioSid),
    getSetting(SETTING_KEYS.whatsappTwilioToken),
    getSetting(SETTING_KEYS.whatsappTwilioFrom),
    getSetting(SETTING_KEYS.whatsappDialog360Key),
    getSetting(SETTING_KEYS.whatsappWaslatechDeviceId),
    getSetting(SETTING_KEYS.whatsappWaslatechDeviceToken),
  ]);

  const hasDbOverride =
    dbEnabled !== null ||
    dbProvider !== null ||
    metaPhone !== null ||
    metaToken !== null ||
    twilioSid !== null ||
    twilioToken !== null ||
    twilioFrom !== null ||
    dialogKey !== null ||
    waslatechDeviceId !== null ||
    waslatechDeviceToken !== null;

  const provider: WhatsAppProviderKind | null = isWhatsAppProvider(dbProvider)
    ? dbProvider
    : null;

  const meta = {
    phoneNumberId: metaPhone ?? process.env.WHATSAPP_META_PHONE_ID ?? null,
    accessToken: metaToken ?? process.env.WHATSAPP_META_TOKEN ?? null,
  };
  const twilio = {
    accountSid: twilioSid ?? process.env.TWILIO_ACCOUNT_SID ?? null,
    authToken: twilioToken ?? process.env.TWILIO_AUTH_TOKEN ?? null,
    fromNumber: twilioFrom ?? process.env.TWILIO_WHATSAPP_FROM ?? null,
  };
  const dialog360 = {
    apiKey: dialogKey ?? process.env.DIALOG360_API_KEY ?? null,
  };
  const waslatech = {
    deviceId: waslatechDeviceId ?? process.env.WASLATECH_DEVICE_ID ?? null,
    deviceToken: waslatechDeviceToken ?? process.env.WASLATECH_DEVICE_TOKEN ?? null,
  };

  let complete = false;
  if (provider === 'meta_cloud') complete = Boolean(meta.phoneNumberId && meta.accessToken);
  else if (provider === 'twilio') complete = Boolean(twilio.accountSid && twilio.authToken && twilio.fromNumber);
  else if (provider === 'dialog360') complete = Boolean(dialog360.apiKey);
  else if (provider === 'waslatech') complete = Boolean(waslatech.deviceId && waslatech.deviceToken);

  const enabled = dbEnabled === 'true' ? true : dbEnabled === 'false' ? false : false;

  return {
    enabled,
    provider,
    meta,
    twilio,
    dialog360,
    waslatech,
    complete,
    source: hasDbOverride ? 'db' : 'env',
  };
}

const WHATSAPP_FIELD_KEYS = {
  enabled: SETTING_KEYS.whatsappEnabled,
  provider: SETTING_KEYS.whatsappProvider,
  metaPhoneNumberId: SETTING_KEYS.whatsappMetaPhoneId,
  metaAccessToken: SETTING_KEYS.whatsappMetaToken,
  twilioAccountSid: SETTING_KEYS.whatsappTwilioSid,
  twilioAuthToken: SETTING_KEYS.whatsappTwilioToken,
  twilioFromNumber: SETTING_KEYS.whatsappTwilioFrom,
  dialog360ApiKey: SETTING_KEYS.whatsappDialog360Key,
  waslatechDeviceId: SETTING_KEYS.whatsappWaslatechDeviceId,
  waslatechDeviceToken: SETTING_KEYS.whatsappWaslatechDeviceToken,
} as const;

/** Persist WhatsApp configuration (only provided fields are written). */
export async function setWhatsAppConfig(
  input: {
    enabled?: boolean;
    provider?: WhatsAppProviderKind;
    metaPhoneNumberId?: string;
    metaAccessToken?: string;
    twilioAccountSid?: string;
    twilioAuthToken?: string;
    twilioFromNumber?: string;
    dialog360ApiKey?: string;
    waslatechDeviceId?: string;
    waslatechDeviceToken?: string;
    /** Field names to delete back to their env default. See clearSetting(). */
    reset?: Array<keyof typeof WHATSAPP_FIELD_KEYS>;
  },
  updatedBy?: string | null,
): Promise<void> {
  if (input.reset?.length) {
    await clearSettings(input.reset.map((f) => WHATSAPP_FIELD_KEYS[f]));
  }

  const writes: Promise<void>[] = [];
  const put = (key: string, val?: string) => {
    if (typeof val === 'string' && val.trim()) {
      writes.push(setSetting(key, val.trim(), updatedBy));
    }
  };

  if (typeof input.enabled === 'boolean') {
    writes.push(setSetting(SETTING_KEYS.whatsappEnabled, input.enabled ? 'true' : 'false', updatedBy));
  }
  if (input.provider) {
    writes.push(setSetting(SETTING_KEYS.whatsappProvider, input.provider, updatedBy));
  }
  put(SETTING_KEYS.whatsappMetaPhoneId, input.metaPhoneNumberId);
  put(SETTING_KEYS.whatsappMetaToken, input.metaAccessToken);
  put(SETTING_KEYS.whatsappTwilioSid, input.twilioAccountSid);
  put(SETTING_KEYS.whatsappTwilioToken, input.twilioAuthToken);
  put(SETTING_KEYS.whatsappTwilioFrom, input.twilioFromNumber);
  put(SETTING_KEYS.whatsappDialog360Key, input.dialog360ApiKey);
  put(SETTING_KEYS.whatsappWaslatechDeviceId, input.waslatechDeviceId);
  put(SETTING_KEYS.whatsappWaslatechDeviceToken, input.waslatechDeviceToken);

  await Promise.all(writes);
}

// ---------------------------------------------------------------------------
// Smart Locks (TTLock) resolution — DB override > env default
// ---------------------------------------------------------------------------

const TTLOCK_DEFAULT_BASE = 'https://euapi.ttlock.com';

export interface TtlockResolvedConfig {
  /** Whether the admin explicitly enabled the live TTLock integration. */
  enabled: boolean;
  clientId: string | null;
  clientSecret: string | null;
  username: string | null;
  /** md5-hashed password (32 hex) — never the plaintext. */
  passwordMd5: string | null;
  apiBase: string;
  /** true when all mandatory credential fields are present. */
  complete: boolean;
  source: 'db' | 'env' | 'none';
  /** A ready-to-use TtlockConfig when complete, else null. */
  config: TtlockConfig | null;
}

/**
 * Resolve the effective TTLock configuration.
 * Precedence per-field: DB override (app_settings) > environment variable.
 * The integration is "active" only when `enabled` is true AND `complete`.
 */
export async function resolveTtlockConfig(): Promise<TtlockResolvedConfig> {
  const [dbEnabled, dbClientId, dbClientSecret, dbUsername, dbPassword, dbApiBase] =
    await Promise.all([
      getSetting(SETTING_KEYS.ttlockEnabled),
      getSetting(SETTING_KEYS.ttlockClientId),
      getSetting(SETTING_KEYS.ttlockClientSecret),
      getSetting(SETTING_KEYS.ttlockUsername),
      getSetting(SETTING_KEYS.ttlockPassword),
      getSetting(SETTING_KEYS.ttlockApiBase),
    ]);

  const hasDbOverride =
    dbEnabled !== null ||
    dbClientId !== null ||
    dbClientSecret !== null ||
    dbUsername !== null ||
    dbPassword !== null ||
    dbApiBase !== null;

  const clientId = dbClientId ?? process.env.TTLOCK_CLIENT_ID ?? null;
  const clientSecret = dbClientSecret ?? process.env.TTLOCK_CLIENT_SECRET ?? null;
  const username = dbUsername ?? process.env.TTLOCK_USERNAME ?? null;
  // DB password is already stored md5-hashed; env password may be plain.
  const rawPassword = dbPassword ?? process.env.TTLOCK_PASSWORD ?? null;
  const passwordMd5 = rawPassword ? toMd5(rawPassword) : null;
  const apiBase = (dbApiBase ?? process.env.TTLOCK_API_BASE ?? TTLOCK_DEFAULT_BASE)
    .trim()
    .replace(/\/+$/, '') || TTLOCK_DEFAULT_BASE;

  const enabled = dbEnabled === 'true' ? true : dbEnabled === 'false' ? false : false;

  const complete = Boolean(clientId && clientSecret && username && passwordMd5);

  const config: TtlockConfig | null =
    complete && clientId && clientSecret && username && passwordMd5
      ? { clientId, clientSecret, username, passwordMd5, apiBase }
      : null;

  return {
    enabled,
    clientId,
    clientSecret,
    username,
    passwordMd5,
    apiBase,
    complete,
    source: hasDbOverride ? 'db' : clientId || clientSecret || username ? 'env' : 'none',
    config,
  };
}

const TTLOCK_FIELD_KEYS = {
  enabled: SETTING_KEYS.ttlockEnabled,
  clientId: SETTING_KEYS.ttlockClientId,
  clientSecret: SETTING_KEYS.ttlockClientSecret,
  username: SETTING_KEYS.ttlockUsername,
  password: SETTING_KEYS.ttlockPassword,
  apiBase: SETTING_KEYS.ttlockApiBase,
} as const;

/** Persist TTLock configuration (only provided non-empty fields are written). */
export async function setTtlockConfig(
  input: {
    enabled?: boolean;
    clientId?: string;
    clientSecret?: string;
    username?: string;
    /** Plaintext or already-md5 password; stored md5-hashed. */
    password?: string;
    apiBase?: string;
    /** Field names to delete back to their env default. See clearSetting(). */
    reset?: Array<keyof typeof TTLOCK_FIELD_KEYS>;
  },
  updatedBy?: string | null,
): Promise<void> {
  if (input.reset?.length) {
    await clearSettings(input.reset.map((f) => TTLOCK_FIELD_KEYS[f]));
  }

  const writes: Promise<void>[] = [];
  const put = (key: string, val?: string) => {
    if (typeof val === 'string' && val.trim()) {
      writes.push(setSetting(key, val.trim(), updatedBy));
    }
  };

  if (typeof input.enabled === 'boolean') {
    writes.push(setSetting(SETTING_KEYS.ttlockEnabled, input.enabled ? 'true' : 'false', updatedBy));
  }
  put(SETTING_KEYS.ttlockClientId, input.clientId);
  put(SETTING_KEYS.ttlockClientSecret, input.clientSecret);
  put(SETTING_KEYS.ttlockUsername, input.username);
  if (typeof input.password === 'string' && input.password.trim()) {
    // Always store md5-hashed, never plaintext.
    writes.push(setSetting(SETTING_KEYS.ttlockPassword, toMd5(input.password.trim()), updatedBy));
  }
  put(SETTING_KEYS.ttlockApiBase, input.apiBase);

  await Promise.all(writes);
}

// ---------------------------------------------------------------------------
// Outbound email resolution — DB override > env default
// ---------------------------------------------------------------------------

export type EmailProviderKind = 'resend' | 'smtp';

export interface EmailResolvedConfig {
  provider: EmailProviderKind | null;
  from: string | null;
  resend: { apiKey: string | null };
  smtp: {
    host: string | null;
    port: number;
    user: string | null;
    password: string | null;
    secure: boolean;
  };
  /** true when the selected provider has all its mandatory fields present. */
  complete: boolean;
  source: 'db' | 'env' | 'none';
}

function isEmailProvider(v: string | null): v is EmailProviderKind {
  return v === 'resend' || v === 'smtp';
}

/**
 * Resolve the effective outbound email configuration.
 * Precedence per-field: DB override (app_settings) > environment variable.
 * Falls back to the pre-existing env var names so nothing regresses for a
 * deployment that only ever set MESSAGE_EMAIL_PROVIDER / RESEND_API_KEY /
 * SMTP_* directly.
 */
export async function resolveEmailConfig(): Promise<EmailResolvedConfig> {
  const [
    dbProvider,
    dbFrom,
    dbResendKey,
    dbSmtpHost,
    dbSmtpPort,
    dbSmtpUser,
    dbSmtpPassword,
    dbSmtpSecure,
  ] = await Promise.all([
    getSetting(SETTING_KEYS.emailProvider),
    getSetting(SETTING_KEYS.emailFrom),
    getSetting(SETTING_KEYS.emailResendApiKey),
    getSetting(SETTING_KEYS.emailSmtpHost),
    getSetting(SETTING_KEYS.emailSmtpPort),
    getSetting(SETTING_KEYS.emailSmtpUser),
    getSetting(SETTING_KEYS.emailSmtpPassword),
    getSetting(SETTING_KEYS.emailSmtpSecure),
  ]);

  const hasDbOverride =
    dbProvider !== null ||
    dbFrom !== null ||
    dbResendKey !== null ||
    dbSmtpHost !== null ||
    dbSmtpPort !== null ||
    dbSmtpUser !== null ||
    dbSmtpPassword !== null ||
    dbSmtpSecure !== null;

  const envProviderRaw = (process.env.MESSAGE_EMAIL_PROVIDER || '').toLowerCase();
  const provider: EmailProviderKind | null = isEmailProvider(dbProvider)
    ? dbProvider
    : isEmailProvider(envProviderRaw)
      ? (envProviderRaw as EmailProviderKind)
      : null;

  const from =
    dbFrom ?? process.env.MESSAGE_FROM_EMAIL ?? process.env.OTP_FROM_EMAIL ?? null;

  const resendApiKey = dbResendKey ?? process.env.RESEND_API_KEY ?? null;

  const smtpHost = dbSmtpHost ?? process.env.SMTP_HOST ?? null;
  const smtpUser = dbSmtpUser ?? process.env.SMTP_USER ?? null;
  const smtpPassword = dbSmtpPassword ?? process.env.SMTP_PASSWORD ?? null;
  const smtpPortRaw = dbSmtpPort ?? process.env.SMTP_PORT;
  const smtpPort = Number(smtpPortRaw) || 587;
  const smtpSecureRaw = dbSmtpSecure ?? process.env.SMTP_SECURE;
  const smtpSecure =
    smtpSecureRaw != null ? smtpSecureRaw.toLowerCase() === 'true' : smtpPort === 465;

  let complete = false;
  if (provider === 'resend') complete = Boolean(resendApiKey);
  else if (provider === 'smtp') complete = Boolean(smtpHost && smtpUser && smtpPassword);

  return {
    provider,
    from,
    resend: { apiKey: resendApiKey },
    smtp: { host: smtpHost, port: smtpPort, user: smtpUser, password: smtpPassword, secure: smtpSecure },
    complete,
    source: hasDbOverride ? 'db' : provider ? 'env' : 'none',
  };
}

const EMAIL_FIELD_KEYS = {
  provider: SETTING_KEYS.emailProvider,
  from: SETTING_KEYS.emailFrom,
  resendApiKey: SETTING_KEYS.emailResendApiKey,
  smtpHost: SETTING_KEYS.emailSmtpHost,
  smtpPort: SETTING_KEYS.emailSmtpPort,
  smtpUser: SETTING_KEYS.emailSmtpUser,
  smtpPassword: SETTING_KEYS.emailSmtpPassword,
  smtpSecure: SETTING_KEYS.emailSmtpSecure,
} as const;

/** Persist outbound email configuration (only provided non-empty fields are written). */
export async function setEmailConfig(
  input: {
    provider?: EmailProviderKind;
    from?: string;
    resendApiKey?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPassword?: string;
    smtpSecure?: boolean;
    /** Field names to delete back to their env default. See clearSetting(). */
    reset?: Array<keyof typeof EMAIL_FIELD_KEYS>;
  },
  updatedBy?: string | null,
): Promise<void> {
  if (input.reset?.length) {
    await clearSettings(input.reset.map((f) => EMAIL_FIELD_KEYS[f]));
  }

  const writes: Promise<void>[] = [];
  const put = (key: string, val?: string) => {
    if (typeof val === 'string' && val.trim()) {
      writes.push(setSetting(key, val.trim(), updatedBy));
    }
  };

  if (input.provider) {
    writes.push(setSetting(SETTING_KEYS.emailProvider, input.provider, updatedBy));
  }
  put(SETTING_KEYS.emailFrom, input.from);
  put(SETTING_KEYS.emailResendApiKey, input.resendApiKey);
  put(SETTING_KEYS.emailSmtpHost, input.smtpHost);
  if (typeof input.smtpPort === 'number' && Number.isFinite(input.smtpPort)) {
    writes.push(setSetting(SETTING_KEYS.emailSmtpPort, String(input.smtpPort), updatedBy));
  }
  put(SETTING_KEYS.emailSmtpUser, input.smtpUser);
  put(SETTING_KEYS.emailSmtpPassword, input.smtpPassword);
  if (typeof input.smtpSecure === 'boolean') {
    writes.push(setSetting(SETTING_KEYS.emailSmtpSecure, input.smtpSecure ? 'true' : 'false', updatedBy));
  }

  await Promise.all(writes);
}

// ---------------------------------------------------------------------------
// Payments (Tap) resolution — DB override > env default
// ---------------------------------------------------------------------------

const TAP_DEFAULT_BASE = 'https://api.tap.company/v2';

export type PaymentProviderKind = 'tap';
export type TapLinkMode = 'charge' | 'invoice';

export interface PaymentResolvedConfig {
  /** Whether the admin explicitly enabled the live payment gateway. */
  enabled: boolean;
  provider: PaymentProviderKind | null;
  tap: {
    secretKey: string | null;
    mode: TapLinkMode;
    apiBase: string;
    merchantId: string | null;
  };
  /** true when the selected provider has all its mandatory fields present. */
  complete: boolean;
  /**
   * true when the configured secret key is a LIVE key (sk_live_*) rather than
   * a sandbox one. Read off the key itself rather than a separate toggle —
   * a toggle is something an admin forgets to flip; the key prefix cannot
   * disagree with reality. The dashboard uses this to show an unmissable
   * "real charges" banner.
   */
  liveKey: boolean;
  source: 'db' | 'env' | 'none';
}

function isPaymentProvider(v: string | null): v is PaymentProviderKind {
  return v === 'tap';
}

/**
 * Resolve the effective payment configuration.
 * Precedence per-field: DB override (app_settings) > environment variable.
 * The gateway is "active" only when `enabled` is true AND `complete`.
 *
 * NOTE: `TAP_WEBHOOK_VERIFY` is intentionally NOT resolvable from the DB —
 * see the comment in registry.ts. It stays a pure env read in readTapConfig().
 */
export async function resolvePaymentConfig(): Promise<PaymentResolvedConfig> {
  const [dbEnabled, dbProvider, dbSecretKey, dbMode, dbApiBase, dbMerchantId] =
    await Promise.all([
      getSetting(SETTING_KEYS.paymentsEnabled),
      getSetting(SETTING_KEYS.paymentsProvider),
      getSetting(SETTING_KEYS.paymentsTapSecretKey),
      getSetting(SETTING_KEYS.paymentsTapMode),
      getSetting(SETTING_KEYS.paymentsTapApiBase),
      getSetting(SETTING_KEYS.paymentsTapMerchantId),
    ]);

  const hasDbOverride =
    dbEnabled !== null ||
    dbProvider !== null ||
    dbSecretKey !== null ||
    dbMode !== null ||
    dbApiBase !== null ||
    dbMerchantId !== null;

  const envProviderRaw = (process.env.PAYMENT_PROVIDER || '').toLowerCase();
  const provider: PaymentProviderKind | null = isPaymentProvider(dbProvider)
    ? dbProvider
    : isPaymentProvider(envProviderRaw)
      ? envProviderRaw
      : null;

  const secretKey = (dbSecretKey ?? process.env.TAP_SECRET_KEY ?? '').trim() || null;

  const modeRaw = (dbMode ?? process.env.TAP_MODE ?? '').toLowerCase();
  const mode: TapLinkMode = modeRaw === 'invoice' ? 'invoice' : 'charge';

  const apiBase =
    (dbApiBase ?? process.env.TAP_API_BASE ?? TAP_DEFAULT_BASE).trim().replace(/\/+$/, '') ||
    TAP_DEFAULT_BASE;

  const merchantId = (dbMerchantId ?? process.env.TAP_MERCHANT_ID ?? '').trim() || null;

  // Enabled: explicit DB override wins; otherwise fall back to the env
  // selector, exactly like resolveChannexConfig. Without this env-selector
  // parity an existing PAYMENT_PROVIDER=tap deployment would go dark on the
  // very first deploy of this change, since app_settings starts empty.
  let enabled: boolean;
  if (dbEnabled === 'true') enabled = true;
  else if (dbEnabled === 'false') enabled = false;
  else enabled = envProviderRaw === 'tap';

  const complete = provider === 'tap' ? Boolean(secretKey) : false;
  const liveKey = Boolean(secretKey?.startsWith('sk_live_'));

  return {
    enabled,
    provider,
    tap: { secretKey, mode, apiBase, merchantId },
    complete,
    liveKey,
    source: hasDbOverride ? 'db' : provider ? 'env' : 'none',
  };
}

const PAYMENT_FIELD_KEYS = {
  enabled: SETTING_KEYS.paymentsEnabled,
  provider: SETTING_KEYS.paymentsProvider,
  tapSecretKey: SETTING_KEYS.paymentsTapSecretKey,
  tapMode: SETTING_KEYS.paymentsTapMode,
  tapApiBase: SETTING_KEYS.paymentsTapApiBase,
  tapMerchantId: SETTING_KEYS.paymentsTapMerchantId,
} as const;

/** Persist payment configuration (only provided non-empty fields are written). */
export async function setPaymentConfig(
  input: {
    enabled?: boolean;
    provider?: PaymentProviderKind;
    tapSecretKey?: string;
    tapMode?: TapLinkMode;
    tapApiBase?: string;
    tapMerchantId?: string;
    /** Field names to delete back to their env default. See clearSetting(). */
    reset?: Array<keyof typeof PAYMENT_FIELD_KEYS>;
  },
  updatedBy?: string | null,
): Promise<void> {
  if (input.reset?.length) {
    await clearSettings(input.reset.map((f) => PAYMENT_FIELD_KEYS[f]));
  }

  const writes: Promise<void>[] = [];
  const put = (key: string, val?: string) => {
    if (typeof val === 'string' && val.trim()) {
      writes.push(setSetting(key, val.trim(), updatedBy));
    }
  };

  if (typeof input.enabled === 'boolean') {
    writes.push(setSetting(SETTING_KEYS.paymentsEnabled, input.enabled ? 'true' : 'false', updatedBy));
  }
  if (input.provider) {
    writes.push(setSetting(SETTING_KEYS.paymentsProvider, input.provider, updatedBy));
  }
  put(SETTING_KEYS.paymentsTapSecretKey, input.tapSecretKey);
  if (input.tapMode === 'charge' || input.tapMode === 'invoice') {
    writes.push(setSetting(SETTING_KEYS.paymentsTapMode, input.tapMode, updatedBy));
  }
  put(SETTING_KEYS.paymentsTapApiBase, input.tapApiBase);
  put(SETTING_KEYS.paymentsTapMerchantId, input.tapMerchantId);

  await Promise.all(writes);
}
