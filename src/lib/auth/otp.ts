import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { isOtpDevMode } from '@/lib/settings/app-settings';
import { authSecret } from '@/lib/auth/secret';

/**
 * OTP (one-time passcode) helpers.
 *
 * DEV MODE: the code is always OTP_DEV_CODE (default 1234), is NOT emailed, and
 * IS returned to the client so it can be shown for easy testing.
 *
 * PRODUCTION (dev mode OFF): a random 4-digit code is generated, hashed,
 * stored, and delivered by email; it is never returned to the client.
 *
 * Dev mode is resolved by `isDevMode()`, which lets an admin flip it at runtime
 * from the dashboard (DB override) on top of the OTP_DEV_MODE env default.
 */

export const OTP_LENGTH = 4;

/**
 * Effective dev mode — honours an admin's runtime override (DB) over the
 * OTP_DEV_MODE env default. Async because it may hit the settings store.
 */
export async function isDevMode(): Promise<boolean> {
  return isOtpDevMode();
}

export function devCode(): string {
  return (process.env.OTP_DEV_CODE ?? '1234').trim();
}

export function otpTtlMinutes(): number {
  const n = Number(process.env.OTP_TTL_MINUTES);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

/**
 * Generate the code to issue for this request. Pass the already-resolved dev
 * mode flag (from `isDevMode()`) to avoid a second settings lookup: fixed code
 * in dev, cryptographically-strong random code in production.
 */
export function generateCode(devMode: boolean): string {
  if (devMode) return devCode();
  // Cryptographically-strong random N-digit code, zero-padded.
  const max = 10 ** OTP_LENGTH;
  return randomInt(0, max).toString().padStart(OTP_LENGTH, '0');
}

/**
 * Hash a code before storing it. We salt with AUTH_SECRET so a leaked DB alone
 * cannot be brute-forced offline without the secret. We never store raw codes.
 */
export function hashCode(code: string): string {
  return createHash('sha256').update(`${authSecret()}:${code}`).digest('hex');
}

/** Constant-time comparison of a submitted code against a stored hash. */
export function verifyCode(submitted: string, storedHash: string): boolean {
  const submittedHash = hashCode(submitted.trim());
  const a = Buffer.from(submittedHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function expiryFromNow(): Date {
  return new Date(Date.now() + otpTtlMinutes() * 60_000);
}
