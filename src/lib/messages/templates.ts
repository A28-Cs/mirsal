// VIORA — message templates.
//
// Guest-facing messages (payment links, the welcome message) go to people the
// server knows nothing about: a guest who booked through Booking.com has no
// VIORA account and no language preference to read. So they carry BOTH
// languages in one message — Arabic first, then English, the ordinary shape
// for transactional messages here. See lib/messages/bilingual-email.ts.
//
// Staff-facing messages keep a single Arabic form: they go to people who
// already work inside the app.

import { bilingualBody, bilingualEmailHtml, bilingualSubject } from './bilingual-email';

/** Format an amount given in halalas (smallest unit) as e.g. "350.00 SAR". */
export function formatAmount(amountMinor: number, currency: string): string {
  return `${(amountMinor / 100).toFixed(2)} ${currency}`;
}

/** SMS body for a payment link. */
export function paymentLinkSms(args: {
  guestName: string;
  propertyName: string;
  amount: number;
  currency: string;
  url: string;
}): string {
  return bilingualBody(
    [
      `أهلاً ${args.guestName}`,
      `مبلغ مستحق للحجز في ${args.propertyName}: ${formatAmount(args.amount, args.currency)}`,
      `يمكنك الدفع بأمان عبر الرابط:`,
      args.url,
    ].join('\n'),
    [
      `Hello ${args.guestName}`,
      `Amount due for your booking at ${args.propertyName}: ${formatAmount(args.amount, args.currency)}`,
      `You can pay securely here:`,
      args.url,
      `— VIORA`,
    ].join('\n'),
  );
}

/** Email subject for a payment link. */
export function paymentLinkSubject(propertyName: string): string {
  return bilingualSubject({
    ar: `رابط دفع حجزك في ${propertyName} — VIORA`,
    en: `Payment link for your booking at ${propertyName} — VIORA`,
  });
}

/** Rich HTML email body for a payment link. */
export function paymentLinkEmailHtml(args: {
  guestName: string;
  propertyName: string;
  amount: number;
  currency: string;
  url: string;
  description?: string;
}): string {
  // The amount and the pay button are shared: one button means the guest can
  // never wonder which of two links is the real one.
  const amount = `
    <div dir="ltr" style="background:#F7F4EF;border:1px solid #eee;border-radius:12px;padding:18px;text-align:center;margin:16px 0">
      <p style="font-size:28px;font-weight:700;margin:0;color:#2B2B2B">${formatAmount(args.amount, args.currency)}</p>
    </div>`;
  const button = `
    <div style="text-align:center;margin:20px 0">
      <a href="${args.url}" style="display:inline-block;background:#C49A6C;color:#2B2B2B;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:10px">ادفع الآن · Pay now</a>
    </div>
    <p dir="ltr" style="color:#999;font-size:12px;margin:8px 0 0;text-align:center">${args.url}</p>`;

  return bilingualEmailHtml(
    `<h2 style="margin:0 0 8px">أهلاً ${args.guestName} 👋</h2>
     <p style="color:#555;margin:0">${args.description ? args.description : `لديك مبلغ مستحق للحجز في ${args.propertyName}.`}</p>
     <p style="color:#888;margin:12px 0 0;font-size:13px">المبلغ المستحق</p>
     ${amount}
     ${button}`,
    `<h2 style="margin:0 0 8px">Hello ${args.guestName} 👋</h2>
     <p style="color:#555;margin:0">You have an amount due for your booking at ${args.propertyName}.</p>
     <p style="color:#888;margin:12px 0 0;font-size:13px">Amount due</p>
     ${amount}
     <p style="color:#888;font-size:13px;margin:20px 0 0;text-align:center">Thank you for choosing VIORA</p>`,
  );
}

/** SMS welcome body. Kept short; includes the lock access code when present. */
export function guestWelcomeSms(args: {
  guestName: string;
  propertyName: string;
  unitNumber: string;
  checkIn: string;
  checkOut: string;
  accessCode?: string | null;
}): string {
  const ar = [
    `أهلاً ${args.guestName} 👋`,
    `تم تأكيد حجزك في ${args.propertyName} - الوحدة ${args.unitNumber}.`,
    `الوصول: ${args.checkIn} | المغادرة: ${args.checkOut}`,
  ];
  const en = [
    `Hello ${args.guestName} 👋`,
    `Your booking at ${args.propertyName} — unit ${args.unitNumber} is confirmed.`,
    `Check-in: ${args.checkIn} | Check-out: ${args.checkOut}`,
  ];
  if (args.accessCode) {
    ar.push(`رمز دخول القفل الذكي: ${args.accessCode}`);
    en.push(`Smart-lock access code: ${args.accessCode}`);
  }
  ar.push('نتمنى لك إقامة سعيدة');
  en.push('Enjoy your stay — VIORA');
  return bilingualBody(ar.join('\n'), en.join('\n'));
}

/** Email subject for the guest welcome message. */
export function guestWelcomeSubject(propertyName: string): string {
  return bilingualSubject({
    ar: `تأكيد حجزك في ${propertyName} — VIORA`,
    en: `Your booking at ${propertyName} is confirmed — VIORA`,
  });
}

/** Rich HTML email body for the guest welcome message. */
export function guestWelcomeEmailHtml(args: {
  guestName: string;
  propertyName: string;
  unitNumber: string;
  checkIn: string;
  checkOut: string;
  accessCode?: string | null;
}): string {
  const row = (label: string, value: string) =>
    `<tr><td style="padding:8px 0;color:#888">${label}</td><td style="padding:8px 0;font-weight:600">${value}</td></tr>`;
  const table = (labels: [string, string, string, string]) => `
    <table style="width:100%;border-collapse:collapse;font-size:15px">
      ${row(labels[0], args.propertyName)}
      ${row(labels[1], args.unitNumber)}
      ${row(labels[2], args.checkIn)}
      ${row(labels[3], args.checkOut)}
    </table>`;

  // The code is a number: printing it once avoids any doubt about which to use.
  const codeBlock = args.accessCode
    ? `<div dir="ltr" style="font-size:30px;font-weight:700;letter-spacing:8px;background:#F7F4EF;border:1px solid #eee;border-radius:12px;padding:16px;text-align:center;color:#2B2B2B;margin:12px 0">${args.accessCode}</div>`
    : '';

  return bilingualEmailHtml(
    `<h2 style="margin:0 0 8px">أهلاً ${args.guestName} 👋</h2>
     <p style="color:#555;margin:0 0 16px">يسعدنا تأكيد حجزك. إليك تفاصيل إقامتك:</p>
     ${table(['العقار', 'الوحدة', 'تاريخ الوصول', 'تاريخ المغادرة'])}
     ${args.accessCode ? `<p style="color:#555;margin:16px 0 0">رمز دخول القفل الذكي:</p>${codeBlock}<p style="color:#999;font-size:12px;margin:0">هذا الرمز صالح طوال فترة إقامتك فقط.</p>` : ''}`,
    `<h2 style="margin:0 0 8px">Hello ${args.guestName} 👋</h2>
     <p style="color:#555;margin:0 0 16px">We're pleased to confirm your booking. Here are the details:</p>
     ${table(['Property', 'Unit', 'Check-in', 'Check-out'])}
     ${args.accessCode ? `<p style="color:#555;margin:16px 0 0">Smart-lock access code:</p>${codeBlock}<p style="color:#999;font-size:12px;margin:0">The code works for the length of your stay only.</p>` : ''}
     <p style="color:#888;font-size:13px;margin:20px 0 0;border-top:1px solid #eee;padding-top:12px">Enjoy your stay — VIORA</p>`,
  );
}

/** WhatsApp body sent to a cleaning worker / maintenance technician when a task is assigned to them. */
export function taskAssignedWhatsAppBody(args: {
  workerName: string;
  title: string;
  unitNumber?: string;
}): string {
  const where = args.unitNumber ? ` — الوحدة ${args.unitNumber}` : '';
  return [
    `أهلاً ${args.workerName} 👋`,
    `تم إسناد مهمة جديدة إليك: ${args.title}${where}.`,
    `يمكنك متابعتها الآن عبر تطبيق VIORA.`,
    `— VIORA`,
  ].join('\n');
}

