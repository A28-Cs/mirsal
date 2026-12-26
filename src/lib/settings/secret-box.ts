import { createCipheriv, createDecipheriv, randomBytes, hkdfSync } from 'node:crypto';

/**
 * VIORA — at-rest encryption for secret-typed `app_settings` values.
 *
 * `app_settings` already stores provider credentials (SMTP password, Resend
 * API key, WhatsApp tokens, TTLock secret) as PLAIN TEXT — there was no
 * encrypt/decrypt helper anywhere in this codebase before this file. That was
 * tolerable while the only secrets in there were low-blast-radius messaging
 * tokens. It stops being tolerable the moment a live Tap `sk_live_*` payment
 * key or a Firebase service-account private key lands in the same table: a
 * DB dump, a backup, a Prisma Studio session, or a branch clone would hand
 * over money-moving or full-GCP-identity credentials in the clear.
 *
 * This module seals those values with AES-256-GCM under a key resolved in two
 * tiers:
 *
 *  1. `SETTINGS_ENCRYPTION_KEY`, if set — a dedicated, independent key. Use
 *     this when you want a key with its own lifecycle, decoupled from the
 *     database credential.
 *  2. Otherwise, DERIVED from `DATABASE_URL` via HKDF-SHA256. `DATABASE_URL`
 *     is already bootstrap-tier — no deployment runs without it — so this
 *     tier requires ZERO new setup on any server that's already running the
 *     app. That matters concretely: an admin without shell/SSH access to a
 *     given deployment (only a login to the app's own dashboard) can still
 *     save a working secret there, because the key needed to encrypt it was
 *     already available to that server the whole time.
 *
 * Why deriving from DATABASE_URL doesn't weaken the threat model this exists
 * for: the scenario we're defending against is "an attacker obtained ONLY a
 * database artifact" — a `pg_dump`, a backup file, a branch clone, a
 * read-only replica, a Prisma Studio session pointed at a copy. None of those
 * artifacts contain `DATABASE_URL` (the connection string lives in the app's
 * environment, never in the data itself), so a key derived from it stays out
 * of reach in exactly the scenario this module protects against. An attacker
 * who separately obtains BOTH the DB artifact AND `DATABASE_URL` has
 * compromised the deployment's environment outright — at that point they can
 * already open a live connection and read every row directly, encrypted or
 * not, so deriving the key from it adds no new exposure.
 *
 * Deliberately NOT derived from `AUTH_SECRET` (see src/lib/auth/secret.ts):
 * AUTH_SECRET rotation is a routine, cheap operation (it just invalidates
 * sessions, which is the point), and reusing it here would mean a routine
 * session-secret rotation silently bricks every stored credential in the
 * platform. `DATABASE_URL` rotates far less often, and when it does, the
 * failure mode is the same as any key rotation: existing ciphertext becomes
 * unreadable, `open()` reports `decryptError`, and app-settings.ts's
 * diagnostics surface that distinctly rather than masquerading as "unset".
 *
 * Threat model, stated so nobody over-trusts this: it protects data AT REST
 * (DB dumps, backups, branch clones, a Prisma Studio session, a read-only
 * analytics replica). It does NOT protect against a process memory dump or a
 * secret accidentally logged — app-settings.ts caches the decrypted
 * plaintext for up to 5s. That exposure already existed before this file;
 * encryption doesn't add it, but it doesn't remove it either.
 *
 * Format: `v1:<iv base64>:<authTag base64>:<ciphertext base64>`. A value
 * without the `v1:` prefix is treated as legacy plaintext and returned as-is
 * by `open()` — that's what makes adopting this a zero-downtime change: old
 * rows keep working unmodified and get sealed the next time they're written.
 */

const ALGORITHM = 'aes-256-gcm';
const PREFIX = 'v1:';
const IV_LENGTH = 12; // recommended GCM nonce size
const KEY_LENGTH = 32; // AES-256
/** Fixed HKDF context string. NEVER change this — doing so silently changes
 *  the derived key for every deployment relying on it, bricking their
 *  existing ciphertext with no error until the next decrypt attempt. */
const HKDF_INFO = 'viora-settings-v1';

/** Thrown by `seal()` when no usable key is configured or derivable. */
export class EncryptionUnavailableError extends Error {
  constructor() {
    super(
      'No settings-encryption key is available: SETTINGS_ENCRYPTION_KEY is ' +
        'not set (or not a valid 32-byte base64 value), and no key could be ' +
        'derived from DATABASE_URL (which is also unset). Refusing to write ' +
        'a secret to app_settings in plaintext.',
    );
    this.name = 'EncryptionUnavailableError';
  }
}

/** A well-formed explicit key from SETTINGS_ENCRYPTION_KEY, or null. */
function loadExplicitKey(): Buffer | null {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY;
  if (!raw) return null;
  let buf: Buffer;
  try {
    buf = Buffer.from(raw, 'base64');
  } catch {
    return null;
  }
  return buf.length === KEY_LENGTH ? buf : null;
}

/** A key deterministically derived from DATABASE_URL, or null if unset. */
function deriveKeyFromDatabaseUrl(): Buffer | null {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return null;
  const derived = hkdfSync('sha256', dbUrl, '', HKDF_INFO, KEY_LENGTH);
  return Buffer.from(derived);
}

/**
 * Resolve the effective encryption key: an explicit SETTINGS_ENCRYPTION_KEY
 * wins when present; otherwise it's derived from DATABASE_URL. Returns null
 * only when NEITHER is set — which, since DATABASE_URL is required for the
 * app to run at all, should only happen in a DB-less demo mode
 * (USE_DATABASE=false) where there's nothing to persist a secret into
 * anyway.
 */
function loadKey(): Buffer | null {
  return loadExplicitKey() ?? deriveKeyFromDatabaseUrl();
}

/** True when a usable encryption key is available (explicit or derived). */
export function isEncryptionConfigured(): boolean {
  return loadKey() !== null;
}

/**
 * Encrypt a plaintext value for storage. Throws `EncryptionUnavailableError`
 * if no key is configured — callers must not fall back to storing plaintext.
 */
export function seal(plaintext: string): string {
  const key = loadKey();
  if (!key) throw new EncryptionUnavailableError();

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export type OpenResult =
  | { value: string; error?: undefined }
  | { value: null; error: 'no_key' | 'bad_key' | 'corrupt' };

/**
 * Decrypt a stored value. A value with no `v1:` prefix is legacy plaintext
 * and is returned unchanged — never treated as an error.
 *
 * On failure, returns `{ value: null, error }` rather than throwing. Callers
 * MUST surface `error` distinctly from "unset" (e.g. as `decryptError: true`
 * in a diagnostics view) — collapsing a decrypt failure into "not configured"
 * is how a misconfigured key silently drops a live integration.
 */
export function open(stored: string): OpenResult {
  if (!stored.startsWith(PREFIX)) {
    return { value: stored };
  }

  const key = loadKey();
  if (!key) return { value: null, error: 'no_key' };

  const parts = stored.slice(PREFIX.length).split(':');
  if (parts.length !== 3) return { value: null, error: 'corrupt' };
  const [ivB64, tagB64, ctB64] = parts;

  try {
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const ciphertext = Buffer.from(ctB64, 'base64');
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return { value: plaintext.toString('utf8') };
  } catch {
    // GCM auth-tag verification failed, or the structure was malformed.
    // Overwhelmingly the real-world cause is a wrong/rotated key (an explicit
    // SETTINGS_ENCRYPTION_KEY changed, or DATABASE_URL was rotated) rather
    // than tampering, so we report it as such — good enough for a
    // diagnostics UI.
    return { value: null, error: 'bad_key' };
  }
}
