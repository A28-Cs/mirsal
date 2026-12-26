// VIORA — access-code business rules
//
// Pure helpers for deriving a code's lifecycle status from its validity window
// and for computing default windows per code type. Kept framework-agnostic so
// both the API routes and any future cron job can reuse them.

import type { AccessCodeStatus, AccessCodeType } from '@/types';

/**
 * Derive the effective status of a code from its window and a "revoked" flag.
 * Revocation always wins; otherwise the status follows the clock.
 */
export function deriveStatus(
  validFrom: Date,
  validTo: Date,
  revoked: boolean,
  now: Date = new Date(),
): AccessCodeStatus {
  if (revoked) return 'revoked';
  if (validTo < now) return 'expired';
  if (validFrom > now) return 'scheduled';
  return 'active';
}

/**
 * Default validity window for a code of a given type.
 * - guest: the booking stay (caller passes checkIn/checkOut).
 * - cleaning/maintenance: the scheduled day (whole day, caller passes the date).
 * - master: effectively permanent.
 */
export function windowForType(
  type: AccessCodeType,
  opts: { start?: Date; end?: Date } = {},
): { validFrom: Date; validTo: Date } {
  const now = new Date();
  if (type === 'master') {
    const far = new Date(now);
    far.setFullYear(far.getFullYear() + 5);
    return { validFrom: now, validTo: far };
  }
  if (type === 'guest') {
    const validFrom = opts.start ?? now;
    const validTo = opts.end ?? new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return { validFrom, validTo };
  }
  // cleaning / maintenance — the whole scheduled day (00:00 → 23:59).
  const day = opts.start ?? now;
  const validFrom = new Date(day);
  validFrom.setHours(0, 0, 0, 0);
  const validTo = new Date(day);
  validTo.setHours(23, 59, 59, 0);
  return { validFrom, validTo };
}

/**
 * Encode the vendor's code handle together with the lock's external id so a
 * later revoke has everything it needs (TTLock's delete requires both the
 * lockId and the keyboardPwdId). Returns "<lockExternalId>:<vendorId>" when a
 * vendor id exists, else just the vendor id, else null.
 */
export function encodeExternalCodeId(
  lockExternalId: string | null | undefined,
  vendorCodeId: string | null | undefined,
): string | null {
  if (!vendorCodeId) return null;
  return lockExternalId ? `${lockExternalId}:${vendorCodeId}` : vendorCodeId;
}

/** Arabic label for a code type (for default labels). */
export function typeLabelAr(type: AccessCodeType): string {
  switch (type) {
    case 'guest': return 'ضيف';
    case 'cleaning': return 'عامل نظافة';
    case 'maintenance': return 'فني صيانة';
    case 'master': return 'رمز رئيسي';
  }
}
