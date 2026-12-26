// VIORA — the caller's own payout bank account («الحساب البنكي»)
//   GET /api/account/bank — read own details
//   PUT /api/account/bank — replace own details (or clear them with blanks)
//
// Self-service from /settings so the account is already on file when a
// settlement or any other payout is made — the operator's «تسوية» modal shows
// an owner's account straight off the owner card (mapUser carries the fields).
//
// Deliberately refused for cleaning_worker/maintenance_worker: crew have no
// financial dealings with the platform. The proxy already excludes them (see
// the 'account/bank' entry in lib/api-permissions.ts); the WORKER_ROLES check
// here is defense in depth, same double-layer posture as every other route.
//
// Only ever touches the SESSION user's row — no id is accepted from the
// client, so there is nothing to tenant-scope.

import { prisma } from '@/lib/prisma';
import { ok, fail, handle, parseBody } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

const WORKER_ROLES = new Set(['cleaning_worker', 'maintenance_worker']);

/** Normalise an IBAN for storage: strip spaces, uppercase. */
function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

// Country code + 2 check digits + 10–30 alphanumerics (SA IBANs are SA + 22
// digits, but owners/companies abroad stay representable). Format-only — no
// checksum, so a typo'd but well-formed IBAN is the user's to catch.
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (WORKER_ROLES.has(scope.role)) return fail('forbidden', 403);

    const user = await prisma.user.findUnique({
      where: { id: scope.userId },
      select: { bankName: true, bankAccountHolder: true, bankIban: true },
    });
    if (!user) return fail('unauthorized', 401);

    return ok({
      bankName: user.bankName ?? '',
      bankAccountHolder: user.bankAccountHolder ?? '',
      bankIban: user.bankIban ?? '',
    });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (WORKER_ROLES.has(scope.role)) return fail('forbidden', 403);

    const body = await parseBody<{
      bankName?: unknown;
      bankAccountHolder?: unknown;
      bankIban?: unknown;
    }>(req);
    if (!body) return fail('invalid_body');

    const bankName = typeof body.bankName === 'string' ? body.bankName.trim() : '';
    const bankAccountHolder =
      typeof body.bankAccountHolder === 'string' ? body.bankAccountHolder.trim() : '';
    const bankIban = typeof body.bankIban === 'string' ? normalizeIban(body.bankIban) : '';

    // All three blank = the user is clearing their details; otherwise all
    // three are required together — a bank name without an IBAN (or the
    // reverse) is useless at settlement time.
    const anyFilled = Boolean(bankName || bankAccountHolder || bankIban);
    if (anyFilled) {
      if (!bankName || !bankAccountHolder || !bankIban) return fail('missing_fields');
      if (bankName.length > 120 || bankAccountHolder.length > 120) return fail('invalid_body');
      if (!IBAN_RE.test(bankIban)) return fail('invalid_iban');
    }

    const saved = await prisma.user.update({
      where: { id: scope.userId },
      data: {
        bankName: anyFilled ? bankName : null,
        bankAccountHolder: anyFilled ? bankAccountHolder : null,
        bankIban: anyFilled ? bankIban : null,
      },
      select: { bankName: true, bankAccountHolder: true, bankIban: true },
    });

    return ok({
      bankName: saved.bankName ?? '',
      bankAccountHolder: saved.bankAccountHolder ?? '',
      bankIban: saved.bankIban ?? '',
    });
  });
}
