// VIORA — owner payout & commission engine.
//
// Pure, framework-free financial logic that turns raw bookings + commission
// rules + expense transactions into:
//   1. an automatically computed commission per booking (no manual entry), and
//   2. a per-owner account statement with a running "balance due / owner
//      payable" figure.
//
// Kept dependency-free so it is unit-testable and reusable by both the API
// route (server) and the store/UI (client). All money is whole SAR (integers).

import type {
  Booking,
  CommissionRule,
  Transaction,
  Property,
  Unit,
  User,
  OwnerAccount,
  OwnerStatement,
  OwnerStatementLine,
} from '@/types';

/** Bookings that actually earn revenue (cancelled bookings never pay out). */
export function isPayoutBooking(b: Pick<Booking, 'status'>): boolean {
  return b.status !== 'cancelled';
}

/**
 * Score how specifically a rule matches a booking. Higher = more specific.
 * A dimension that is set on the rule AND matches the booking adds weight; a
 * dimension set on the rule that does NOT match disqualifies the rule (returns
 * null). A null (wildcard) dimension neither adds weight nor disqualifies.
 *
 * Weights: owner (4) > property (2) > source (1). This makes an owner-specific
 * rule outrank a property-specific one, which outranks a source-only rule,
 * which outranks the company-wide default (all-wildcard, score 0).
 */
export function ruleMatchScore(
  rule: CommissionRule,
  booking: Pick<Booking, 'ownerId' | 'propertyId' | 'source'>,
): number | null {
  if (!rule.isActive) return null;
  let score = 0;
  if (rule.ownerId != null) {
    if (rule.ownerId !== booking.ownerId) return null;
    score += 4;
  }
  if (rule.propertyId != null) {
    if (rule.propertyId !== booking.propertyId) return null;
    score += 2;
  }
  if (rule.source != null) {
    if (rule.source !== booking.source) return null;
    score += 1;
  }
  return score;
}

/**
 * Select the best commission rule for a booking: highest explicit `priority`
 * first, then most specific match, then newest. Returns null when nothing
 * matches (caller should fall back to the booking's own `commission`).
 */
export function selectRule(
  rules: CommissionRule[],
  booking: Pick<Booking, 'ownerId' | 'propertyId' | 'source'>,
): CommissionRule | null {
  let best: { rule: CommissionRule; score: number } | null = null;
  for (const rule of rules) {
    const score = ruleMatchScore(rule, booking);
    if (score === null) continue;
    if (
      !best ||
      rule.priority > best.rule.priority ||
      (rule.priority === best.rule.priority && score > best.score)
    ) {
      best = { rule, score };
    }
  }
  return best?.rule ?? null;
}

/** Apply a rule to a gross amount, returning a whole-SAR commission. */
export function commissionFromRule(rule: CommissionRule, gross: number): number {
  if (rule.basis === 'flat') return Math.max(0, Math.round(rule.flatAmount));
  const pct = Math.min(100, Math.max(0, rule.rate));
  return Math.max(0, Math.round((gross * pct) / 100));
}

export interface ComputedCommission {
  bookingId: string;
  gross: number;
  commission: number;
  ruleId?: string;
  ruleName?: string;
  /** true when the value came from a rule; false = fell back to booking.commission. */
  fromRule: boolean;
}

/**
 * The automated commission engine: for each payout-eligible booking, pick the
 * best matching rule and compute the commission. When no rule matches, fall
 * back to the booking's stored `commission` (so nothing regresses for existing
 * manually-entered data).
 */
export function computeCommissions(
  bookings: Booking[],
  rules: CommissionRule[],
): ComputedCommission[] {
  const activeRules = rules.filter((r) => r.isActive);
  return bookings.filter(isPayoutBooking).map((b) => {
    const gross = b.totalAmount ?? 0;
    const rule = selectRule(activeRules, b);
    if (rule) {
      return {
        bookingId: b.id,
        gross,
        commission: commissionFromRule(rule, gross),
        ruleId: rule.id,
        ruleName: rule.name,
        fromRule: true,
      };
    }
    return {
      bookingId: b.id,
      gross,
      commission: Math.max(0, Math.round(b.commission ?? 0)),
      fromRule: false,
    };
  });
}

/**
 * Sum expense transactions attributed to each booking. Only `type === 'expense'`
 * rows with a bookingId count (commission rows are engine-derived, not here).
 *
 * A NEGATIVE expense is a refund / credit note (e.g. a supplier returns money
 * for a booking) and is summed WITH ITS SIGN, so it reduces the booking's
 * expense total — a refund that was previously clamped to zero and lost. The
 * per-booking total may therefore go negative when refunds exceed costs, which
 * correctly increases the owner's net payable for that booking.
 */
export function expensesByBooking(transactions: Transaction[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== 'expense' || !t.bookingId) continue;
    map.set(t.bookingId, (map.get(t.bookingId) ?? 0) + Math.round(t.amount));
  }
  return map;
}

export interface PayoutInputs {
  bookings: Booking[];
  rules: CommissionRule[];
  transactions: Transaction[];
  /** Existing ledger rows (for paid/unpaid state). Keyed later by bookingId. */
  accounts?: OwnerAccount[];
}

export interface BookingPayout {
  bookingId: string;
  ownerId: string;
  propertyId: string;
  unitId: string;
  gross: number;
  commission: number;
  commissionRuleId?: string;
  commissionRuleName?: string;
  expenses: number;
  netPayable: number;
  paidOut: boolean;
}

/**
 * Compute the full per-booking payout for every payout-eligible booking:
 *   netPayable = gross − commission − expenses  (never below 0)
 * Merges any existing OwnerAccount rows to carry the paid/unpaid flag.
 */
export function computeBookingPayouts(inputs: PayoutInputs): BookingPayout[] {
  const { bookings, rules, transactions, accounts = [] } = inputs;
  const commissions = new Map(
    computeCommissions(bookings, rules).map((c) => [c.bookingId, c]),
  );
  const expenses = expensesByBooking(transactions);
  const paidByBooking = new Map(accounts.map((a) => [a.bookingId, a.paidOut]));

  return bookings.filter(isPayoutBooking).map((b) => {
    const c = commissions.get(b.id);
    const gross = c?.gross ?? b.totalAmount ?? 0;
    const commission = c?.commission ?? 0;
    const exp = expenses.get(b.id) ?? 0;
    // POLICY (confirmed): the owner never bears a per-booking deficit. When
    // commission + expenses exceed the gross, netPayable floors at 0 and the
    // business absorbs the shortfall rather than billing the owner. This is a
    // deliberate business rule, not a rounding accident — do not remove the
    // floor without changing that policy.
    const netPayable = Math.max(0, gross - commission - exp);
    return {
      bookingId: b.id,
      ownerId: b.ownerId,
      propertyId: b.propertyId,
      unitId: b.unitId,
      gross,
      commission,
      commissionRuleId: c?.ruleId,
      commissionRuleName: c?.ruleName,
      expenses: exp,
      netPayable,
      paidOut: paidByBooking.get(b.id) ?? false,
    };
  });
}

export interface OwnerBalance {
  ownerId: string;
  gross: number;
  commission: number;
  expenses: number;
  netPayable: number; // total owed across all bookings
  paidOut: number; // portion already settled
  balanceDue: number; // still outstanding (unpaid)
  bookings: number;
}

/** Aggregate booking payouts into a per-owner balance / owner-payable figure. */
export function ownerBalances(payouts: BookingPayout[]): Map<string, OwnerBalance> {
  const map = new Map<string, OwnerBalance>();
  for (const p of payouts) {
    const cur =
      map.get(p.ownerId) ??
      ({
        ownerId: p.ownerId,
        gross: 0,
        commission: 0,
        expenses: 0,
        netPayable: 0,
        paidOut: 0,
        balanceDue: 0,
        bookings: 0,
      } satisfies OwnerBalance);
    cur.gross += p.gross;
    cur.commission += p.commission;
    cur.expenses += p.expenses;
    cur.netPayable += p.netPayable;
    if (p.paidOut) cur.paidOut += p.netPayable;
    else cur.balanceDue += p.netPayable;
    cur.bookings += 1;
    map.set(p.ownerId, cur);
  }
  return map;
}

/** Convenience: the outstanding balance-due for a single owner. */
export function ownerBalanceFor(
  ownerId: string,
  payouts: BookingPayout[],
): OwnerBalance {
  return (
    ownerBalances(payouts).get(ownerId) ?? {
      ownerId,
      gross: 0,
      commission: 0,
      expenses: 0,
      netPayable: 0,
      paidOut: 0,
      balanceDue: 0,
      bookings: 0,
    }
  );
}

function inWindow(dateStr: string, from?: string, to?: string): boolean {
  const d = dateStr.slice(0, 10);
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

export interface StatementInputs {
  owner: Pick<User, 'id' | 'name' | 'email' | 'phone'>;
  bookings: Booking[];
  rules: CommissionRule[];
  transactions: Transaction[];
  properties: Pick<Property, 'id' | 'nameAr'>[];
  units: Pick<Unit, 'id' | 'unitNumber' | 'propertyId'>[];
  accounts?: OwnerAccount[];
  from?: string;
  to?: string;
  generatedAt?: string;
}

/**
 * Build a complete account statement STRICTLY scoped to one owner: only that
 * owner's bookings are included, filtered to an optional [from,to] check-in
 * window. This is the single source of truth for the per-owner CSV/PDF exports.
 */
export function buildOwnerStatement(inputs: StatementInputs): OwnerStatement {
  const {
    owner,
    bookings,
    rules,
    transactions,
    properties,
    units,
    accounts = [],
    from,
    to,
    generatedAt = new Date().toISOString(),
  } = inputs;

  const propName = (id: string) => properties.find((p) => p.id === id)?.nameAr ?? '—';
  const unitLabel = (id: string) => {
    const u = units.find((x) => x.id === id);
    return u ? `وحدة ${u.unitNumber}` : '—';
  };

  // Strict owner scoping + date window on the booking's check-in.
  const ownerBookings = bookings.filter(
    (b) => b.ownerId === owner.id && isPayoutBooking(b) && inWindow(b.checkIn, from, to),
  );

  const payouts = computeBookingPayouts({
    bookings: ownerBookings,
    rules,
    transactions,
    accounts,
  });
  const payoutByBooking = new Map(payouts.map((p) => [p.bookingId, p]));

  const lines: OwnerStatementLine[] = ownerBookings
    .map((b) => {
      const p = payoutByBooking.get(b.id)!;
      return {
        bookingId: b.id,
        propertyName: propName(b.propertyId),
        unitLabel: unitLabel(b.unitId),
        guestName: b.guestName,
        source: b.source,
        checkIn: b.checkIn.slice(0, 10),
        checkOut: b.checkOut.slice(0, 10),
        nights: b.nightsCount ?? 0,
        gross: p.gross,
        commission: p.commission,
        commissionRuleName: p.commissionRuleName,
        expenses: p.expenses,
        netPayable: p.netPayable,
        paidOut: p.paidOut,
      } satisfies OwnerStatementLine;
    })
    // Newest check-in first, with a deterministic id tie-break. The old
    // comparator returned -1 for equal dates in BOTH directions (a<b?1:-1),
    // which is inconsistent and let the row order drift between runs.
    .sort((a, b) => {
      if (a.checkIn !== b.checkIn) return a.checkIn < b.checkIn ? 1 : -1;
      return a.bookingId.localeCompare(b.bookingId);
    });

  const bal = ownerBalanceFor(owner.id, payouts);
  const propIds = new Set(ownerBookings.map((b) => b.propertyId));
  const unitIds = new Set(ownerBookings.map((b) => b.unitId));

  return {
    ownerId: owner.id,
    ownerName: owner.name,
    ownerEmail: owner.email,
    ownerPhone: owner.phone,
    from,
    to,
    generatedAt,
    lines,
    totals: {
      gross: bal.gross,
      commission: bal.commission,
      expenses: bal.expenses,
      netPayable: bal.netPayable,
      paidOut: bal.paidOut,
      balanceDue: bal.balanceDue,
      bookings: bal.bookings,
      properties: propIds.size,
      units: unitIds.size,
    },
  };
}
