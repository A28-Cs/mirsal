// VIORA — public contact form submission
//   POST /api/contact   { name, email, phone?, subject?, message }
//     -> sends the message as a real email to the VIORA inbox via the
//        configured email provider (SMTP in production), persisted by
//        dispatchMessage for an audit trail. Public (no auth).
//
// The recipient is CONTACT_RECIPIENT_EMAIL, falling back to the configured
// sender address (MESSAGE_FROM_EMAIL / SMTP_USER) so it always lands somewhere
// the operator controls.

import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { dispatchMessage } from '@/lib/messages/send';
import { messageProviderStatus } from '@/lib/messages/provider';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ContactPayload {
  name?: string;
  email?: string;
  phone?: string;
  subject?: string;
  message?: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function recipient(): string {
  return (
    process.env.CONTACT_RECIPIENT_EMAIL ??
    process.env.MESSAGE_FROM_EMAIL ??
    process.env.SMTP_USER ??
    process.env.OTP_FROM_EMAIL ??
    'info@nextdigital.sa'
  );
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<ContactPayload>(req);
    const name = (body?.name ?? '').trim();
    const email = (body?.email ?? '').trim().toLowerCase();
    const phone = (body?.phone ?? '').trim();
    const subject = (body?.subject ?? '').trim();
    const message = (body?.message ?? '').trim();

    // Validation: name, valid email and a non-trivial message are required.
    if (name.length < 2 || !EMAIL_RE.test(email) || message.length < 5) {
      return fail('invalid_input');
    }
    // Guard against abuse / oversized payloads.
    if (name.length > 120 || subject.length > 200 || message.length > 5000) {
      return fail('input_too_long');
    }

    const mailSubject = subject
      ? `رسالة تواصل: ${subject}`
      : `رسالة تواصل جديدة من ${name}`;

    // Plain-text body (also used as the persisted body / fallback).
    const text = [
      'وصلتك رسالة جديدة من نموذج التواصل في موقع VIORA:',
      '',
      `الاسم: ${name}`,
      `البريد: ${email}`,
      phone ? `الجوال: ${phone}` : '',
      subject ? `الموضوع: ${subject}` : '',
      '',
      'الرسالة:',
      message,
    ]
      .filter((l) => l !== '')
      .join('\n');

    // Custom RTL HTML shell (defaultEmailHtml is for plain text only).
    const rows: string[] = [
      `<tr><td style="padding:6px 0;color:#8a7248;font-weight:700;width:90px">الاسم</td><td style="padding:6px 0">${escapeHtml(name)}</td></tr>`,
      `<tr><td style="padding:6px 0;color:#8a7248;font-weight:700">البريد</td><td style="padding:6px 0"><a href="mailto:${escapeHtml(email)}" style="color:#2e2a24">${escapeHtml(email)}</a></td></tr>`,
    ];
    if (phone) rows.push(`<tr><td style="padding:6px 0;color:#8a7248;font-weight:700">الجوال</td><td style="padding:6px 0">${escapeHtml(phone)}</td></tr>`);
    if (subject) rows.push(`<tr><td style="padding:6px 0;color:#8a7248;font-weight:700">الموضوع</td><td style="padding:6px 0">${escapeHtml(subject)}</td></tr>`);

    const html = `
  <div dir="rtl" style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#2e2a24">
    <p style="margin:0 0 16px;color:#8a7248;font-weight:700;letter-spacing:1px;">VIORA</p>
    <h2 style="margin:0 0 14px;font-size:18px">رسالة تواصل جديدة</h2>
    <table style="width:100%;border-collapse:collapse;font-size:14px;line-height:1.8">${rows.join('')}</table>
    <div style="margin:16px 0 0;padding:14px 16px;background:#f5f2ec;border-radius:10px;font-size:14px;line-height:1.9;white-space:pre-wrap">${escapeHtml(message)}</div>
    <p style="color:#aaa;font-size:12px;margin:24px 0 0;border-top:1px solid #eee;padding-top:12px">VIORA — نموذج التواصل من الموقع</p>
  </div>`;

    const result = await dispatchMessage({
      channel: 'email',
      to: recipient(),
      subject: mailSubject,
      body: text,
      html,
    });

    if (!result.ok) {
      return fail('send_failed', 502);
    }

    const status = await messageProviderStatus();
    return ok({ sent: true, provider: status.email.provider });
  });
}
