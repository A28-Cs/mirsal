import { redirect } from 'next/navigation';

// /payments was the sidebar "المدفوعات" module until 2026-08-21. Payment links
// are now created from the booking card (one live link per booking) and the
// log itself lives at /payment-logs (سجلات الدفع), reached from Settings.
// Kept only so notification actionUrls / bookmarks minted before the move
// still land somewhere useful.
export default function LegacyPaymentsRedirect() {
  redirect('/payment-logs');
}
