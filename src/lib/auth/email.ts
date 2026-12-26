import { otpTtlMinutes } from './otp';
import { dispatchMessage } from '@/lib/messages/send';
import { bilingualBody, bilingualEmailHtml, bilingualSubject } from '@/lib/messages/bilingual-email';

/**
 * OTP email delivery.
 *
 * In dev mode we never send a real email — the code is logged to the server
 * console (and also surfaced in the API response for convenience). The caller
 * passes the already-resolved `devMode` flag (from `isDevMode()`).
 *
 * In production we route the email through the shared messaging system
 * (`dispatchMessage`), which honours `MESSAGE_EMAIL_PROVIDER` (smtp | resend |
 * mock). This means a working SMTP mail server is enough — Resend is NOT
 * required. `dispatchMessage` never throws (it records the failure on the
 * message row), so a mail-provider hiccup can no longer crash the login
 * endpoint. We still surface a hard failure to the caller so the API can
 * report "couldn't send" instead of silently locking the user out.
 */
export async function sendOtpEmail(
  to: string,
  code: string,
  devMode: boolean,
): Promise<void> {
  if (devMode) {
    console.log(
      `\n[OTP][DEV] code for ${to} is "${code}" (valid ${otpTtlMinutes()} min). ` +
        `Email delivery is disabled in dev mode.\n`,
    );
    return;
  }

  const minutes = otpTtlMinutes();
  const result = await dispatchMessage({
    channel: 'email',
    to,
    subject: bilingualSubject({
      ar: `رمز الدخول إلى VIORA: ${code}`,
      en: `Your VIORA sign-in code: ${code}`,
    }),
    body: bilingualBody(
      `رمز الدخول إلى VIORA هو: ${code}\n` +
        `هذا الرمز صالح لمدة ${minutes} دقائق. إذا لم تطلب الدخول، تجاهل هذه الرسالة.`,
      `Your VIORA sign-in code is: ${code}\n` +
        `It is valid for ${minutes} minutes. If you did not request it, ignore this message.`,
    ),
    html: otpEmailHtml(code),
  });

  if (!result.ok) {
    // Surface the failure so the API layer can respond with a clear error
    // rather than pretending the code was delivered.
    throw new Error(`Failed to send OTP email: ${result.error ?? 'send_failed'}`);
  }
}

/**
 * The code itself is shared by both halves: it is a number, identical either
 * way, and printing it twice invites the recipient to type the wrong one.
 */
function codeBlock(code: string): string {
  return `<div dir="ltr" style="font-size:32px;font-weight:700;letter-spacing:8px;background:#F7F4EF;border:1px solid #eee;border-radius:12px;padding:16px;text-align:center;margin:16px 0">${code}</div>`;
}

function otpEmailHtml(code: string): string {
  const minutes = otpTtlMinutes();
  return bilingualEmailHtml(
    `<h2 style="margin:0 0 8px">رمز الدخول إلى VIORA</h2>
     <p style="color:#555;margin:0">استخدم الرمز التالي لإكمال تسجيل الدخول:</p>
     ${codeBlock(code)}
     <p style="color:#888;font-size:13px;margin:0">هذا الرمز صالح لمدة ${minutes} دقائق. إذا لم تطلب الدخول، تجاهل هذه الرسالة.</p>`,
    `<h2 style="margin:0 0 8px">Your VIORA sign-in code</h2>
     <p style="color:#555;margin:0">Use this code to finish signing in:</p>
     ${codeBlock(code)}
     <p style="color:#888;font-size:13px;margin:0">It is valid for ${minutes} minutes. If you did not request it, ignore this message.</p>`,
  );
}
