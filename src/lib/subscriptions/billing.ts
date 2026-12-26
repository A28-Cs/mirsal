// VIORA — subscription billing helpers
//
// Shared date math + policy constants for the self-serve subscription flow:
//   - /register -> companies/[id]/subscribe  (start a 14-day trial; a paid
//     plan is a one-off Tap charge, no card is ever saved — see that route)
//   - subscriptions/cron/charge               (daily: suspend lapsed periods)
//
// Policy (confirmed with the product owner):
//   TRIAL_DAYS — free-access window before the first charge is required.
//   Renewal is manual: when a paid period lapses the cron suspends the
//   company (suspensionReason 'payment_due') and the owner pays again through
//   the same subscribe endpoint — no auto-charge, no retry count.

export const TRIAL_DAYS = 14;

/** Now + N days. */
export function addDays(from: Date, days: number): Date {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Advance a date by one calendar month, clamping to the last day of the target
 * month (so Jan 31 -> Feb 28/29 rather than overflowing into March).
 */
export function addOneMonth(from: Date): Date {
  const d = new Date(from);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}
