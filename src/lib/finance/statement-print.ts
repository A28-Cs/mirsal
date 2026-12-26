// VIORA — branded, owner-scoped statement/report printing.
//
// Turns an OwnerStatement (built by buildOwnerStatement — strictly scoped to a
// single owner) into a branded, print-to-PDF HTML document. No native PDF
// dependency: we open a print window and let the browser render to PDF, which
// keeps the bundle lean and works offline. All money is whole SAR.

import { formatNumber, formatDateShort } from '@/lib/time/datetime';
import { toast } from '@/lib/ui/toast-events';
import type { AppLanguage } from '@/lib/prefs/preferences';
import type { OwnerStatement } from '@/types';

// The statement follows the language of whoever printed it: this is a document
// they hand to an owner, and it used to come out Arabic-only even for someone
// working the whole app in English. The caller passes its own preference.
type Ctx = { language: AppLanguage; timezone: string };

/** Labels for both languages, picked once per render. */
const LABELS = {
  ar: {
    docTitle: 'كشف حساب المالك',
    issued: 'تاريخ الإصدار',
    owner: 'المالك',
    email: 'البريد الإلكتروني',
    phone: 'الجوال',
    bookings: 'عدد الحجوزات',
    propsUnits: 'العقارات / الوحدات',
    gross: 'إجمالي الإيرادات',
    commission: 'إجمالي العمولات',
    expenses: 'المصروفات',
    balanceDue: 'المبلغ المستحق للمالك',
    empty: 'لا توجد حجوزات ضمن الفترة المحددة لهذا المالك.',
    thProperty: 'العقار', thUnit: 'الوحدة', thGuest: 'الضيف', thSource: 'المصدر',
    thIn: 'الدخول', thOut: 'الخروج', thNights: 'ليالٍ', thGross: 'الإيراد',
    thCommission: 'العمولة', thExpenses: 'مصروفات', thNet: 'الصافي للمالك',
    thStatus: 'الحالة', total: 'الإجمالي', paid: 'مدفوع', due: 'مستحق',
    footer: (name: string, date: string) =>
      `هذا الكشف خاص بالمالك «${name}» فقط — VIORA لإدارة الأملاك · ${date}`,
    fileName: 'كشف_حساب',
  },
  en: {
    docTitle: 'Owner Statement',
    issued: 'Issued',
    owner: 'Owner',
    email: 'Email',
    phone: 'Phone',
    bookings: 'Bookings',
    propsUnits: 'Properties / Units',
    gross: 'Total revenue',
    commission: 'Total commission',
    expenses: 'Expenses',
    balanceDue: 'Amount due to the owner',
    empty: 'No bookings for this owner within the selected period.',
    thProperty: 'Property', thUnit: 'Unit', thGuest: 'Guest', thSource: 'Source',
    thIn: 'Check-in', thOut: 'Check-out', thNights: 'Nights', thGross: 'Revenue',
    thCommission: 'Commission', thExpenses: 'Expenses', thNet: 'Net to owner',
    thStatus: 'Status', total: 'Total', paid: 'Paid', due: 'Due',
    footer: (name: string, date: string) =>
      `This statement is for ${name} only — VIORA Property Management · ${date}`,
    fileName: 'owner_statement',
  },
} as const;

const GOLD = '#C49A6C';

const SOURCE_LABEL: Record<'ar' | 'en', Record<string, string>> = {
  ar: {
    airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda', expedia: 'Expedia',
    almatar: 'المطار', almosafer: 'المسافر', vrbo: 'Vrbo', other: 'قناة أخرى',
    direct: 'مباشر', manual: 'يدوي', whatsapp: 'واتساب',
  },
  en: {
    airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda', expedia: 'Expedia',
    almatar: 'Almatar', almosafer: 'Almosafer', vrbo: 'Vrbo', other: 'Other channel',
    direct: 'Direct', manual: 'Manual', whatsapp: 'WhatsApp',
  },
};

const num = (n: number, ctx: Ctx) => formatNumber(n, ctx);
const sar = (n: number, ctx: Ctx) =>
  `${num(Math.round(n), ctx)} ${ctx.language === 'en' ? 'SAR' : 'ر.س'}`;
const shortDate = (iso: string, ctx: Ctx) => formatDateShort(iso, ctx);
const esc = (s: string) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string),
  );

/** A human window label, e.g. "1 January 2026 to 31 March 2026" / "كل الفترات". */
function windowLabel(from: string | undefined, to: string | undefined, ctx: Ctx): string {
  const en = ctx.language === 'en';
  const d = (iso: string) => shortDate(iso, ctx);
  if (from && to) return en ? `${d(from)} to ${d(to)}` : `من ${d(from)} إلى ${d(to)}`;
  if (from) return en ? `From ${d(from)}` : `من ${d(from)}`;
  if (to) return en ? `Until ${d(to)}` : `حتى ${d(to)}`;
  return en ? 'All periods' : 'كل الفترات';
}

/**
 * Build the full branded HTML document for an owner statement. Exposed
 * separately so it can be unit-tested (contains no DOM/window access).
 */
export function ownerStatementHtml(st: OwnerStatement, ctx: Ctx): string {
  const L = LABELS[ctx.language === 'en' ? 'en' : 'ar'];
  const rtl = ctx.language !== 'en';
  const genDate = shortDate(st.generatedAt, ctx);
  const rows = st.lines
    .map(
      (l, i) => `
      <tr class="${i % 2 ? 'alt' : ''}">
        <td>${esc(l.propertyName)}</td>
        <td>${esc(l.unitLabel)}</td>
        <td>${esc(l.guestName)}</td>
        <td>${esc(SOURCE_LABEL[ctx.language === 'en' ? 'en' : 'ar'][l.source] ?? l.source)}</td>
        <td class="num">${shortDate(l.checkIn, ctx)}</td>
        <td class="num">${shortDate(l.checkOut, ctx)}</td>
        <td class="num">${num(l.nights, ctx)}</td>
        <td class="num">${sar(l.gross, ctx)}</td>
        <td class="num">${sar(l.commission, ctx)}</td>
        <td class="num">${sar(l.expenses, ctx)}</td>
        <td class="num strong">${sar(l.netPayable, ctx)}</td>
        <td class="num">${l.paidOut ? `<span class="paid">${L.paid}</span>` : `<span class="due">${L.due}</span>`}</td>
      </tr>`,
    )
    .join('');

  const t = st.totals;

  return `<!DOCTYPE html>
<html lang="${rtl ? 'ar' : 'en'}" dir="${rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${L.docTitle} — ${esc(st.ownerName)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=IBM+Plex+Sans+Arabic:wght@400;600;700&family=Noto+Kufi+Arabic:wght@600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Cairo', 'IBM Plex Sans Arabic', -apple-system, 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #2B2B2B; margin: 0; padding: 28px; background: #fff; }
  .brand { display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid ${GOLD}; padding-bottom: 16px; margin-bottom: 20px; }
  .brand .logo { font-family: 'Noto Kufi Arabic', 'IBM Plex Sans Arabic', sans-serif; font-size: 30px; font-weight: 900; letter-spacing: 4px; color: ${GOLD}; }
  .brand .logo small { display: block; font-size: 11px; letter-spacing: 2px; color: #6E6E6E; font-weight: 600; }
  .brand .doc { text-align: ${rtl ? 'left' : 'right'}; }
  .brand .doc h1 { font-family: 'Cairo', 'IBM Plex Sans Arabic', sans-serif; font-weight: 700; margin: 0; font-size: 18px; }
  .brand .doc p { margin: 2px 0 0; font-size: 12px; color: #6E6E6E; }
  .owner { display: flex; gap: 24px; flex-wrap: wrap; background: #FAF7F2; border: 1px solid #F0EBE3; border-radius: 12px; padding: 14px 18px; margin-bottom: 18px; }
  .owner div { font-size: 13px; }
  .owner label { display: block; font-size: 11px; color: #6E6E6E; margin-bottom: 2px; }
  .owner b { font-size: 14px; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
  .card { border: 1px solid #F0EBE3; border-radius: 12px; padding: 12px 14px; }
  .card.due { border-color: ${GOLD}; background: #FBF6EF; }
  .card label { display: block; font-size: 11px; color: #6E6E6E; margin-bottom: 4px; }
  .card b { font-size: 17px; }
  .card.due b { color: ${GOLD}; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 8px 6px; text-align: ${rtl ? 'right' : 'left'}; border-bottom: 1px solid #EEE7DC; }
  th { background: #2B2B2B; color: #fff; font-weight: 700; font-size: 11px; }
  tr.alt td { background: #FBF9F5; }
  td.num { text-align: center; white-space: nowrap; }
  td.strong { font-weight: 800; }
  .paid { color: #059669; font-weight: 700; }
  .due { color: #B45309; font-weight: 700; }
  tfoot td { background: #F3EADF; font-weight: 800; border-top: 2px solid ${GOLD}; }
  .foot { margin-top: 26px; font-size: 11px; color: #9a9a9a; text-align: center; border-top: 1px solid #F0EBE3; padding-top: 12px; }
  .empty { text-align: center; padding: 40px; color: #9a9a9a; }
  @media print { body { padding: 0; } .noprint { display: none; } }
</style>
</head>
<body>
  <div class="brand">
    <div class="logo">VIORA<small>PROPERTY MANAGEMENT</small></div>
    <div class="doc">
      <h1>${L.docTitle}</h1>
      <p>${windowLabel(st.from, st.to, ctx)}</p>
      <p>${L.issued}: ${genDate}</p>
    </div>
  </div>

  <div class="owner">
    <div><label>${L.owner}</label><b>${esc(st.ownerName)}</b></div>
    <div><label>${L.email}</label><b dir="ltr">${esc(st.ownerEmail || '—')}</b></div>
    <div><label>${L.phone}</label><b dir="ltr">${esc(st.ownerPhone || '—')}</b></div>
    <div><label>${L.bookings}</label><b>${num(t.bookings, ctx)}</b></div>
    <div><label>${L.propsUnits}</label><b>${num(t.properties, ctx)} / ${num(t.units, ctx)}</b></div>
  </div>

  <div class="cards">
    <div class="card"><label>${L.gross}</label><b>${sar(t.gross, ctx)}</b></div>
    <div class="card"><label>${L.commission}</label><b>${sar(t.commission, ctx)}</b></div>
    <div class="card"><label>${L.expenses}</label><b>${sar(t.expenses, ctx)}</b></div>
    <div class="card due"><label>${L.balanceDue}</label><b>${sar(t.balanceDue, ctx)}</b></div>
  </div>

  ${
    st.lines.length === 0
      ? `<div class="empty">${L.empty}</div>`
      : `<table>
    <thead>
      <tr>
        <th>${L.thProperty}</th><th>${L.thUnit}</th><th>${L.thGuest}</th><th>${L.thSource}</th>
        <th>${L.thIn}</th><th>${L.thOut}</th><th>${L.thNights}</th>
        <th>${L.thGross}</th><th>${L.thCommission}</th><th>${L.thExpenses}</th><th>${L.thNet}</th><th>${L.thStatus}</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr>
        <td colspan="7">${L.total}</td>
        <td class="num">${sar(t.gross, ctx)}</td>
        <td class="num">${sar(t.commission, ctx)}</td>
        <td class="num">${sar(t.expenses, ctx)}</td>
        <td class="num">${sar(t.netPayable, ctx)}</td>
        <td class="num">${sar(t.paidOut, ctx)} ${L.paid}</td>
      </tr>
    </tfoot>
  </table>`
  }

  <div class="foot">
    ${L.footer(esc(st.ownerName), genDate)}
  </div>
</body>
</html>`;
}

/**
 * Open the branded statement in a new window and trigger the print dialog
 * (user chooses "Save as PDF"). Browser-only.
 */
export function printOwnerStatement(st: OwnerStatement, ctx: Ctx): void {
  const html = ownerStatementHtml(st, ctx);
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) {
    toast.error('اسمح بالنوافذ المنبثقة في المتصفح لطباعة الكشف.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  // Give the browser a tick to lay out before invoking print.
  w.onload = () => {
    w.focus();
    w.print();
  };
}

/** Owner-scoped CSV export (replaces the generic all-owners CSV). */
export function ownerStatementCsv(st: OwnerStatement, ctx: Ctx): string {
  const L = LABELS[ctx.language === 'en' ? 'en' : 'ar'];
  const head = [
    L.thProperty, L.thUnit, L.thGuest, L.thSource, L.thIn, L.thOut, L.thNights,
    L.thGross, L.thCommission, L.thExpenses, L.thNet, L.thStatus,
  ];
  const lines = st.lines.map((l) =>
    [
      l.propertyName, l.unitLabel, l.guestName, l.source, l.checkIn, l.checkOut,
      l.nights, l.gross, l.commission, l.expenses, l.netPayable,
      l.paidOut ? L.paid : L.due,
    ]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(','),
  );
  const totals = [
    L.total, '', '', '', '', '', '',
    st.totals.gross, st.totals.commission, st.totals.expenses, st.totals.netPayable,
    `${L.due} ${st.totals.balanceDue}`,
  ]
    .map((c) => `"${String(c).replace(/"/g, '""')}"`)
    .join(',');
  return '\ufeff' + [head.join(','), ...lines, totals].join('\n');
}

/** Trigger a browser download of the owner-scoped CSV. Browser-only. */
export function downloadOwnerStatementCsv(st: OwnerStatement, ctx: Ctx): void {
  const L = LABELS[ctx.language === 'en' ? 'en' : 'ar'];
  const csv = ownerStatementCsv(st, ctx);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${L.fileName}_${st.ownerName}_${st.generatedAt.slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
