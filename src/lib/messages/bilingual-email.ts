// Bilingual transactional email.
//
// The server has no way to know which language a recipient reads: the language
// preference lives in the browser's localStorage, and most of these messages go
// to people who have never opened the app (a guest paying a link, someone
// signing in for the first time). So every transactional email carries BOTH
// languages in one message — Arabic first, right-to-left, then a rule, then
// English left-to-right. That is the ordinary shape for transactional mail in
// the Gulf, and it needs no recipient-language column to get right.
//
// Subjects follow the same rule, joined by a pipe: "رمز الدخول | Sign-in code".

export interface BilingualText {
  ar: string;
  en: string;
}

/** `ar | en` — the subject line shape for every bilingual message. */
export function bilingualSubject(text: BilingualText): string {
  return `${text.ar} | ${text.en}`;
}

/** Plain-text body: the Arabic block, a rule, then the English block. */
export function bilingualBody(ar: string, en: string): string {
  return `${ar}\n\n----------------------------------------\n\n${en}`;
}

const FONT = 'system-ui,Segoe UI,Arial,sans-serif';

/**
 * Wrap two already-rendered HTML fragments into one email. Each half declares
 * its own direction, so Arabic and English both read correctly in clients that
 * ignore the outer `dir`.
 */
export function bilingualEmailHtml(arHtml: string, enHtml: string): string {
  return `
  <div style="font-family:${FONT};max-width:560px;margin:auto;padding:24px;color:#2B2B2B">
    <div dir="rtl" lang="ar" style="text-align:right">${arHtml}</div>
    <hr style="border:0;border-top:1px solid #E8E1D6;margin:28px 0" />
    <div dir="ltr" lang="en" style="text-align:left">${enHtml}</div>
  </div>`;
}
