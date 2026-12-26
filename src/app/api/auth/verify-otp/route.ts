import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyCode } from '@/lib/auth/otp';
import { createSession } from '@/lib/auth/session';
import { mapUser, withModuleAccess } from '@/lib/data/mappers';

export const dynamic = 'force-dynamic';

const MAX_ATTEMPTS = 5;

/**
 * POST /api/auth/verify-otp  { email, code }
 *
 * Verifies the submitted code against the latest unconsumed, unexpired OTP for
 * the email. On success: consumes the code, creates a session, sets the
 * session cookie, and returns the user. Limits attempts to mitigate guessing.
 */
export async function POST(req: NextRequest) {
  let email = '';
  let code = '';
  try {
    const body = await req.json();
    email = String(body?.email ?? '').trim().toLowerCase();
    code = String(body?.code ?? '').trim();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_body' }, { status: 400 });
  }

  if (!email || !code) {
    return NextResponse.json({ ok: false, error: 'missing_fields' }, { status: 400 });
  }

  // Latest unconsumed code for this email.
  const otp = await prisma.otpCode.findFirst({
    where: { email, consumed: false },
    orderBy: { createdAt: 'desc' },
  });

  if (!otp) {
    return NextResponse.json({ ok: false, error: 'no_active_code' }, { status: 400 });
  }

  if (otp.expiresAt < new Date()) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { consumed: true } });
    return NextResponse.json({ ok: false, error: 'code_expired' }, { status: 400 });
  }

  if (otp.attempts >= MAX_ATTEMPTS) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { consumed: true } });
    return NextResponse.json({ ok: false, error: 'too_many_attempts' }, { status: 429 });
  }

  if (!verifyCode(code, otp.codeHash)) {
    await prisma.otpCode.update({
      where: { id: otp.id },
      data: { attempts: { increment: 1 } },
    });
    return NextResponse.json({ ok: false, error: 'invalid_code' }, { status: 400 });
  }

  // Success — consume the code and load the user.
  await prisma.otpCode.update({ where: { id: otp.id }, data: { consumed: true } });

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    return NextResponse.json({ ok: false, error: 'user_unavailable' }, { status: 403 });
  }

  await createSession(user.id);

  // mapUser() carries adminRole (RBAC Phase 1) and withModuleAccess() attaches
  // the live per-role permission snapshot (Phase 2) so client-side gating
  // (Sidebar/RouteGuard) matches what the server actually enforces from the
  // very first page load, not just after a subsequent hydrate().
  return NextResponse.json({ ok: true, user: withModuleAccess(mapUser(user)) });
}
