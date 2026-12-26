import { isProductionRuntime } from '@/lib/settings/app-settings';

/**
 * The shared auth secret used to (a) HMAC-sign session cookies
 * (`src/lib/auth/session.ts`) and (b) salt the OTP code hash
 * (`src/lib/auth/otp.ts`). Both call sites are synchronous and run BEFORE any
 * database lookup — a session cookie has to be verified before we know which
 * user it belongs to, and an OTP hash has to be computed before it's stored.
 * That's why this can never move to the DB-backed settings store: there's no
 * way to read `app_settings` without a secret-independent DB round trip
 * happening first, and gating that round trip on a value this function is
 * supposed to produce would be circular.
 *
 * SECURITY: previously this fell back to the literal string 'dev-secret' when
 * AUTH_SECRET was unset, in every environment including production. That
 * means any production deployment that forgot to set the env var signed every
 * session cookie (and salted every OTP hash) with a value published in this
 * repo's history — sessions were forgeable and OTP hashes were crackable
 * offline by anyone who could read the source. We now hard-fail at first use
 * in production instead of silently downgrading security. Dev/test keep the
 * fallback so local work and CI never need the var set.
 */
export function authSecret(): string {
  const value = process.env.AUTH_SECRET;
  if (value) return value;

  if (isProductionRuntime()) {
    throw new Error(
      'AUTH_SECRET is not set. Refusing to sign sessions / hash OTP codes with a ' +
        'known fallback value in production — this would make sessions forgeable ' +
        'and OTP codes crackable offline. Set AUTH_SECRET (a long random string) ' +
        'in this deployment\'s environment before starting the app.',
    );
  }

  return 'dev-secret';
}
