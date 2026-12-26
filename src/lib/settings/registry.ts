/**
 * VIORA — declarative metadata for every `app_settings` key.
 *
 * `SETTING_KEYS` (`src/lib/settings/app-settings.ts`) is the source of truth
 * for *which keys exist*; this file is the source of truth for *what they
 * mean* — which env var(s) they fall back to, whether they're secret, which
 * admin-settings group they belong to, and an Arabic label for the
 * dashboard. It exists so `describeSettings()` (the diagnostics view) and
 * `secret-box.ts` (which values get encrypted) can work generically over
 * every key instead of each resolver hard-coding its own list.
 *
 * IMPORTANT — this file deliberately does NOT import from app-settings.ts,
 * even though every key below also appears in `SETTING_KEYS` there. app-
 * settings.ts needs `isSecretKey()` from this file inside `getSetting()` /
 * `setSetting()`, which are defined above `SETTING_KEYS` is even usable as a
 * value (imports execute before a module's own top-level `const`s do) — an
 * import the other way around would be a circular dependency that resolves
 * to `SETTING_KEYS` being read before it's initialized. Keeping the key
 * strings as literals here, duplicated from app-settings.ts, breaks the
 * cycle. `tests/unit/app-settings.test.ts` asserts the two lists stay in
 * sync so the duplication can't silently drift.
 *
 * Adding a new DB-backed setting in a later phase means adding one entry
 * here (matching the literal key you add to `SETTING_KEYS`) — nothing else
 * in this file needs to change.
 */

export type SettingKind = 'secret' | 'plain' | 'bool' | 'int' | 'url';

export type SettingGroup =
  | 'otp'
  | 'channel_manager'
  | 'whatsapp'
  | 'locks'
  | 'finance'
  | 'email'
  // Not populated yet — reserved for later phases of the .env reduction plan
  // (payments/Tap, SMS/OurSMS, push/FCM, and the misc scalar batch) so the
  // SettingGroup union doesn't need to change shape when they land.
  | 'payments'
  | 'sms'
  | 'push'
  | 'misc';

export interface SettingSpec {
  /** The app_settings DB key (matches a SETTING_KEYS value). */
  key: string;
  /** Env var fallback(s), in precedence order. Empty when there is none. */
  env: string[];
  kind: SettingKind;
  group: SettingGroup;
  /** Arabic label for the admin dashboard. */
  label: string;
}

const spec = (
  key: string,
  env: string[],
  kind: SettingKind,
  group: SettingGroup,
  label: string,
): SettingSpec => ({ key, env, kind, group, label });

export const SETTING_SPECS: Readonly<Record<string, SettingSpec>> = Object.freeze({
  otp_dev_mode: spec('otp_dev_mode', ['OTP_DEV_MODE'], 'bool', 'otp', 'وضع تطوير رمز الدخول (OTP)'),

  // --- Channel Manager (Channex) ---
  channex_enabled: spec(
    'channex_enabled',
    // Not a direct name match: the env fallback is derived from
    // CHANNEL_MANAGER_PROVIDER === 'channex' in resolveChannexConfig(),
    // not read as a boolean directly. Listed here for the diagnostics view.
    ['CHANNEL_MANAGER_PROVIDER'],
    'bool',
    'channel_manager',
    'تفعيل مزامنة القنوات (Channex)',
  ),
  channex_api_url: spec('channex_api_url', ['CHANNEX_API_URL'], 'url', 'channel_manager', 'رابط واجهة Channex'),
  channex_api_key: spec('channex_api_key', ['CHANNEX_API_KEY'], 'secret', 'channel_manager', 'مفتاح Channex'),
  channex_property_id: spec(
    'channex_property_id',
    ['CHANNEX_PROPERTY_ID'],
    'plain',
    'channel_manager',
    'معرّف العقار في Channex',
  ),

  // --- WhatsApp Business ---
  whatsapp_enabled: spec('whatsapp_enabled', [], 'bool', 'whatsapp', 'تفعيل واتساب الحقيقي'),
  whatsapp_provider: spec(
    'whatsapp_provider',
    [],
    'plain',
    'whatsapp',
    'مزوّد واتساب (Meta / Twilio / 360dialog / WaslaTech)',
  ),
  whatsapp_meta_phone_id: spec(
    'whatsapp_meta_phone_id',
    ['WHATSAPP_META_PHONE_ID'],
    'plain',
    'whatsapp',
    'معرّف رقم Meta Cloud',
  ),
  whatsapp_meta_token: spec(
    'whatsapp_meta_token',
    ['WHATSAPP_META_TOKEN'],
    'secret',
    'whatsapp',
    'توكن Meta Cloud',
  ),
  whatsapp_twilio_sid: spec(
    'whatsapp_twilio_sid',
    ['TWILIO_ACCOUNT_SID'],
    'plain',
    'whatsapp',
    'Twilio Account SID',
  ),
  whatsapp_twilio_token: spec(
    'whatsapp_twilio_token',
    ['TWILIO_AUTH_TOKEN'],
    'secret',
    'whatsapp',
    'Twilio Auth Token',
  ),
  whatsapp_twilio_from: spec(
    'whatsapp_twilio_from',
    ['TWILIO_WHATSAPP_FROM'],
    'plain',
    'whatsapp',
    'رقم Twilio المرسل',
  ),
  whatsapp_dialog360_key: spec(
    'whatsapp_dialog360_key',
    ['DIALOG360_API_KEY'],
    'secret',
    'whatsapp',
    'مفتاح 360dialog',
  ),
  whatsapp_waslatech_device_id: spec(
    'whatsapp_waslatech_device_id',
    ['WASLATECH_DEVICE_ID'],
    'plain',
    'whatsapp',
    'معرّف جهاز WaslaTech',
  ),
  whatsapp_waslatech_device_token: spec(
    'whatsapp_waslatech_device_token',
    ['WASLATECH_DEVICE_TOKEN'],
    'secret',
    'whatsapp',
    'توكن جهاز WaslaTech',
  ),

  // --- Smart Locks (TTLock) ---
  ttlock_enabled: spec('ttlock_enabled', [], 'bool', 'locks', 'تفعيل الأقفال الذكية (TTLock)'),
  ttlock_client_id: spec('ttlock_client_id', ['TTLOCK_CLIENT_ID'], 'plain', 'locks', 'TTLock Client ID'),
  ttlock_client_secret: spec(
    'ttlock_client_secret',
    ['TTLOCK_CLIENT_SECRET'],
    'secret',
    'locks',
    'TTLock Client Secret',
  ),
  ttlock_username: spec('ttlock_username', ['TTLOCK_USERNAME'], 'plain', 'locks', 'اسم مستخدم TTLock'),
  ttlock_password: spec('ttlock_password', ['TTLOCK_PASSWORD'], 'secret', 'locks', 'كلمة مرور TTLock'),
  ttlock_api_base: spec('ttlock_api_base', ['TTLOCK_API_BASE'], 'url', 'locks', 'رابط واجهة TTLock'),

  // --- Finance ---
  admin_fee_rate: spec('admin_fee_rate', [], 'int', 'finance', 'نسبة الرسوم الإدارية الافتراضية'),

  // --- Outbound email ---
  email_provider: spec('email_provider', ['MESSAGE_EMAIL_PROVIDER'], 'plain', 'email', 'مزوّد البريد (Resend / SMTP)'),
  email_from: spec('email_from', ['MESSAGE_FROM_EMAIL', 'OTP_FROM_EMAIL'], 'plain', 'email', 'عنوان المُرسِل'),
  email_resend_api_key: spec('email_resend_api_key', ['RESEND_API_KEY'], 'secret', 'email', 'مفتاح Resend'),
  email_smtp_host: spec('email_smtp_host', ['SMTP_HOST'], 'plain', 'email', 'SMTP Host'),
  email_smtp_port: spec('email_smtp_port', ['SMTP_PORT'], 'int', 'email', 'SMTP Port'),
  email_smtp_user: spec('email_smtp_user', ['SMTP_USER'], 'plain', 'email', 'SMTP User'),
  email_smtp_password: spec('email_smtp_password', ['SMTP_PASSWORD'], 'secret', 'email', 'SMTP Password'),
  email_smtp_secure: spec('email_smtp_secure', ['SMTP_SECURE'], 'bool', 'email', 'SMTP TLS الصريح'),

  // --- Payments (Tap) ---
  // NOTE: TAP_WEBHOOK_VERIFY is deliberately NOT here and has no DB key. A
  // dashboard control reading "stop verifying payment webhook signatures" is
  // a "mark any payment as paid" button — it stays env-only, permanently.
  payments_enabled: spec(
    'payments_enabled',
    // Like channex_enabled, the env fallback is derived from the selector
    // (PAYMENT_PROVIDER === 'tap') rather than read as a boolean directly.
    ['PAYMENT_PROVIDER'],
    'bool',
    'payments',
    'تفعيل بوابة الدفع الحقيقية',
  ),
  payments_provider: spec('payments_provider', ['PAYMENT_PROVIDER'], 'plain', 'payments', 'مزوّد الدفع'),
  payments_tap_secret_key: spec(
    'payments_tap_secret_key',
    ['TAP_SECRET_KEY'],
    'secret',
    'payments',
    'مفتاح Tap السري',
  ),
  payments_tap_mode: spec('payments_tap_mode', ['TAP_MODE'], 'plain', 'payments', 'نوع رابط Tap (charge / invoice)'),
  payments_tap_api_base: spec('payments_tap_api_base', ['TAP_API_BASE'], 'url', 'payments', 'رابط واجهة Tap'),
  payments_tap_merchant_id: spec(
    'payments_tap_merchant_id',
    ['TAP_MERCHANT_ID'],
    'plain',
    'payments',
    'معرّف التاجر في Tap',
  ),
});

/** True when `key` should be encrypted at rest (secret-box.ts) before storage. */
export function isSecretKey(key: string): boolean {
  return SETTING_SPECS[key]?.kind === 'secret';
}

/** Look up the spec for a key, or undefined if it isn't registered. */
export function getSettingSpec(key: string): SettingSpec | undefined {
  return SETTING_SPECS[key];
}

/** All registered specs, grouped for the diagnostics UI. */
export function allSettingSpecs(): SettingSpec[] {
  return Object.values(SETTING_SPECS);
}
