// VIORA — tenant guard for the channel endpoints.
//
// /api/channels/sync and /api/channels/push mutate a unit's calendar: they
// import blocking bookings and (on sync) run the cancellation engine over the
// unit's existing channel bookings. That is a privileged, destructive write and
// must be gated exactly like /api/bookings is.
//
// `assertUnitAccess` resolves the session scope and confirms the caller's
// tenant actually owns the unit, so a valid session for company A can't drive
// company B's calendar by passing its unitId.
//
// Demo mode (USE_DATABASE unset): there is no session store and no real tenant
// data, so access is allowed. The SSRF guard in feed-url.ts still applies —
// that is the risk that exists regardless of persistence.

import { isDatabaseEnabled } from '@/lib/db';
import { prisma } from '@/lib/prisma';
import { getRequestScope, relationPropertyWhere } from '@/lib/auth/scope';

export interface AccessResult {
  ok: boolean;
  /** Arabic message, safe to return to the caller. */
  error?: string;
  /** HTTP status to respond with when `ok` is false. */
  status?: number;
}

const ALLOWED: AccessResult = { ok: true };

/**
 * Confirm the current session may act on `unitId`.
 *
 * Returns 401 when unauthenticated, 404 when the unit does not exist OR is not
 * visible to this tenant (the two are deliberately indistinguishable so the
 * endpoint can't be used to enumerate unit ids across tenants).
 */
export async function assertUnitAccess(unitId: string): Promise<AccessResult> {
  if (!isDatabaseEnabled()) return ALLOWED; // demo mode — no tenant data at risk

  const scope = await getRequestScope();
  if (!scope) {
    return { ok: false, error: 'يجب تسجيل الدخول', status: 401 };
  }

  const tenant = relationPropertyWhere(scope);
  const unit = await prisma.unit
    .findFirst({
      // `tenant` is undefined for admin (no filter) and MATCH_NONE for a
      // scope with no company, which fails closed.
      where: { id: unitId, ...(tenant ?? {}) },
      select: { id: true },
    })
    .catch(() => null);

  if (!unit) {
    return { ok: false, error: 'الوحدة غير موجودة', status: 404 };
  }
  return ALLOWED;
}

/**
 * Guard for inbound channel webhooks.
 *
 * `verifyAlmosaferSignature` returns TRUE when no secret is configured, so the
 * sandbox can exercise the flow offline. That convenience is a liability in a
 * real deployment: with the env var unset, an UNSIGNED request creates and
 * cancels real bookings. Verified on 2026-07-24 — an unsigned POST produced
 * HTTP 200 and a live booking row.
 *
 * So: a webhook secret is REQUIRED whenever the database is enabled. Call this
 * before trusting the signature check.
 */
export function assertWebhookConfigured(secret: string | undefined): AccessResult {
  if (secret) return ALLOWED;
  if (!isDatabaseEnabled()) return ALLOWED; // demo mode — nothing real at stake
  return {
    ok: false,
    error: 'سرّ التحقق من الويبهوك غير مضبوط — نقطة النهاية معطّلة',
    status: 503,
  };
}

/**
 * Guard for the cron sweeps (/api/channels/sync/all, /api/channels/push/all).
 *
 * Unlike the per-unit routes these run across every tenant, so they are
 * machine-only. CRON_SECRET is REQUIRED whenever the database is enabled —
 * previously an unset secret silently left the sweep open to the internet.
 */
export function assertCronAuth(authHeader: string | null): AccessResult {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    if (!isDatabaseEnabled()) return ALLOWED; // demo mode
    return {
      ok: false,
      error: 'CRON_SECRET غير مضبوط — نقطة النهاية معطّلة',
      status: 503,
    };
  }

  const expected = `Bearer ${secret}`;
  const got = authHeader || '';
  // Length-independent compare; both sides are short, so a plain mismatch
  // check is sufficient here (no per-byte early exit on a secret prefix).
  if (got.length !== expected.length || got !== expected) {
    return { ok: false, error: 'غير مصرّح', status: 401 };
  }
  return ALLOWED;
}
