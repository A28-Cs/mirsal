import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { generateCode, hashCode, expiryFromNow, isDevMode, devCode } from '@/lib/auth/otp';
import { sendOtpEmail } from '@/lib/auth/email';

export const dynamic = 'force-dynamic';

/**
 * Classify a failed sendOtpEmail() error for the client. Surfaces the
 * specific "no real provider configured" case (points the admin at
 * Settings) separately from a generic send failure (mail server down, bad
 * credentials, etc.).
 */
function otpEmailErrorCode(err: unknown): 'email_not_configured' | 'email_send_failed' {
  const message = err instanceof Error ? err.message : '';
  return message.includes('email_not_configured') ? 'email_not_configured' : 'email_send_failed';
}

/**
 * POST /api/auth/request-otp  { email }
 *
 * Issues a one-time code for a registered, active user.
 *
 * By deliberate product decision this is a closed, staff-only login (no
 * public signup happens here — accounts are provisioned by an admin/company
 * registration), so an unknown email responds with an explicit
 * `email_not_found` (404) instead of the generic ok:true used to avoid
 * account-enumeration on public signup surfaces. A registered-but-inactive
 * user still gets the generic response below (no code issued, no error
 * revealed). In DEV MODE we additionally return { devCode } so the UI can
 * show the fixed code for testing.
 */
export async function POST(req: NextRequest) {
  let email = '';
  try {
    const body = await req.json();
    email = String(body?.email ?? '').trim().toLowerCase();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_body' }, { status: 400 });
  }

  if (!email || !email.includes('@')) {
    return NextResponse.json({ ok: false, error: 'invalid_email' }, { status: 400 });
  }

  // Resolve dev mode once (honours the admin's runtime override over env).
  const devMode = await isDevMode();

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    return NextResponse.json({ ok: false, error: 'email_not_found' }, { status: 404 });
  }

  // Only issue a code for active, registered users.
  if (user.isActive) {
    const code = generateCode(devMode);

    // Invalidate any previous unconsumed codes for this email, then store the
    // new one (hashed). We never persist the raw code.
    await prisma.otpCode.updateMany({
      where: { email, consumed: false },
      data: { consumed: true },
    });
    await prisma.otpCode.create({
      data: {
        email,
        codeHash: hashCode(code),
        expiresAt: expiryFromNow(),
        userId: user.id,
      },
    });

    try {
      await sendOtpEmail(email, code, devMode);
    } catch (err) {
      // Email delivery failed (e.g. mail server unreachable / misconfigured).
      // Respond with a clear JSON error so the UI shows a helpful message
      // instead of a generic "couldn't reach the server".
      console.error('[request-otp] failed to send OTP email:', err);
      return NextResponse.json(
        { ok: false, error: otpEmailErrorCode(err) },
        { status: 502 },
      );
    }
  }

  const res: { ok: true; devMode: boolean; devCode?: string } = {
    ok: true,
    devMode,
  };
  // In dev mode, surface the fixed code so testing needs no inbox.
  if (devMode) res.devCode = devCode();

  return NextResponse.json(res);
}
