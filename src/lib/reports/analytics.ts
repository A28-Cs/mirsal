// VIORA — Reports & Analytics derive layer.
//
// Pure, framework-free aggregation behind the /reports overview: the period
// window, the KPI totals with a previous-period comparison, the revenue vs
// expenses time series, the channel mix, the property ranking and the
// data-driven insights. Everything is computed from the store slices the
// page already had (transactions, bookings, units, properties, tasks) — no
// new endpoints, no invented numbers. Same pattern as lib/locks/derive.ts:
// the page composes these helpers, the components only render.
//
// Before this layer existed the page's period <select> was decorative — it
// changed the CSV filename and nothing else, every KPI was an all-time total.
// `periodWindow` + `summarizeFinancials` make the control real, and the
// previous window of equal length gives every KPI an honest "vs last period"
// delta instead of a fabricated one.

import type { Booking, BookingSource, Property, Task, Transaction, Unit, UnitStatus } from '@/types';
import { isMaintenanceDone } from './maintenance-report';

export type ReportPeriod = 'month' | 'quarter' | 'year' | 'all';

export interface PeriodWindow {
  /** Inclusive start (ms). -Infinity for 'all'. */
  from: number;
  /** Exclusive end (ms). +Infinity for 'all'. */
  to: number;
  /** The equally long window immediately before `from`; null for 'all'. */
  previous: { from: number; to: number } | null;
}

/** Calendar-aligned window for the current month / quarter / year. */
export function periodWindow(period: ReportPeriod, now: Date = new Date()): PeriodWindow {
  if (period === 'all') return { from: -Infinity, to: Infinity, previous: null };
  const y = now.getFullYear();
  const m = now.getMonth();
  let start: Date;
  let end: Date;
  let prevStart: Date;
  if (period === 'month') {
    start = new Date(y, m, 1);
    end = new Date(y, m + 1, 1);
    prevStart = new Date(y, m - 1, 1);
  } else if (period === 'quarter') {
    const q = Math.floor(m / 3) * 3;
    start = new Date(y, q, 1);
    end = new Date(y, q + 3, 1);
    prevStart = new Date(y, q - 3, 1);
  } else {
    start = new Date(y, 0, 1);
    end = new Date(y + 1, 0, 1);
    prevStart = new Date(y - 1, 0, 1);
  }
  return {
    from: start.getTime(),
    to: end.getTime(),
    previous: { from: prevStart.getTime(), to: start.getTime() },
  };
}

function ms(value: string | undefined): number {
  if (!value) return NaN;
  return new Date(value).getTime();
}

function within(t: number, from: number, to: number): boolean {
  return !Number.isNaN(t) && t >= from && t < to;
}

/** Transactions dated inside [from, to). Rows without a parsable date are kept
 *  only for the all-time window so legacy rows never vanish from totals. */
export function transactionsIn(rows: Transaction[], from: number, to: number): Transaction[] {
  if (from === -Infinity && to === Infinity) return rows;
  return rows.filter((t) => within(ms(t.date || t.createdAt), from, to));
}

/** Bookings whose check-in falls inside [from, to). */
export function bookingsIn(rows: Booking[], from: number, to: number): Booking[] {
  if (from === -Infinity && to === Infinity) return rows;
  return rows.filter((b) => within(ms(b.checkIn), from, to));
}

export interface FinancialTotals {
  revenue: number;
  expenses: number;
  commissions: number;
  net: number;
  bookings: number;
  /** Net as a share of revenue (0–100); null when there is no revenue. */
  margin: number | null;
}

export function summarizeFinancials(transactions: Transaction[], bookings: Booking[]): FinancialTotals {
  let revenue = 0;
  let expenses = 0;
  let commissions = 0;
  for (const t of transactions) {
    if (t.type === 'revenue') revenue += t.amount;
    else if (t.type === 'expense') expenses += t.amount;
    else if (t.type === 'commission') commissions += t.amount;
  }
  const net = revenue - expenses - commissions;
  return {
    revenue,
    expenses,
    commissions,
    net,
    bookings: bookings.length,
    margin: revenue > 0 ? (net / revenue) * 100 : null,
  };
}

/** Percent change current vs previous. null when there is no usable
 *  baseline — including a previous value of 0, where any ratio is
 *  meaningless (0 → 0 is "no data", not "0% change"). */
export function percentChange(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export interface TrendPoint {
  /** Bucket start (ms) — the component formats it for the locale. */
  at: number;
  /** 'day' or 'month' — tells the axis how to label the bucket. */
  grain: 'day' | 'month';
  revenue: number;
  expenses: number;
}

/**
 * Revenue vs expenses over the window. A single month is bucketed by day;
 * longer windows by month. The all-time window spans the oldest→newest
 * transaction, capped at the most recent 12 months so the chart stays
 * legible. Empty buckets are kept so gaps read as gaps, not as a
 * compressed axis.
 */
export function revenueTrend(transactions: Transaction[], period: ReportPeriod, window: PeriodWindow, now: Date = new Date()): TrendPoint[] {
  const dated = transactions
    .map((t) => ({ t, at: ms(t.date || t.createdAt) }))
    .filter((x) => !Number.isNaN(x.at) && (x.t.type === 'revenue' || x.t.type === 'expense'));

  if (period === 'month') {
    const start = new Date(window.from);
    const days = Math.round((window.to - window.from) / 86_400_000);
    const buckets: TrendPoint[] = Array.from({ length: days }, (_, i) => ({
      at: new Date(start.getFullYear(), start.getMonth(), i + 1).getTime(),
      grain: 'day',
      revenue: 0,
      expenses: 0,
    }));
    for (const { t, at } of dated) {
      if (!within(at, window.from, window.to)) continue;
      const d = new Date(at);
      const idx = d.getDate() - 1;
      const b = buckets[idx];
      if (!b) continue;
      if (t.type === 'revenue') b.revenue += t.amount;
      else b.expenses += t.amount;
    }
    return buckets;
  }

  let first: Date;
  let last: Date;
  if (period === 'all') {
    if (dated.length === 0) return [];
    const min = Math.min(...dated.map((x) => x.at));
    const max = Math.max(...dated.map((x) => x.at));
    last = new Date(new Date(max).getFullYear(), new Date(max).getMonth(), 1);
    first = new Date(new Date(min).getFullYear(), new Date(min).getMonth(), 1);
    const floor = new Date(last.getFullYear(), last.getMonth() - 11, 1);
    if (first < floor) first = floor;
  } else {
    first = new Date(window.from);
    const end = new Date(window.to);
    last = new Date(end.getFullYear(), end.getMonth() - 1, 1);
    // Don't draw months that haven't started yet (a year view in March
    // shouldn't show nine empty columns to the right).
    const cur = new Date(now.getFullYear(), now.getMonth(), 1);
    if (cur < last) last = cur;
  }

  const buckets: TrendPoint[] = [];
  const index = new Map<string, TrendPoint>();
  for (let d = new Date(first); d <= last; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const p: TrendPoint = { at: d.getTime(), grain: 'month', revenue: 0, expenses: 0 };
    buckets.push(p);
    index.set(`${d.getFullYear()}-${d.getMonth()}`, p);
  }
  for (const { t, at } of dated) {
    const d = new Date(at);
    const b = index.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (!b) continue;
    if (t.type === 'revenue') b.revenue += t.amount;
    else b.expenses += t.amount;
  }
  return buckets;
}

export interface ChannelSlice {
  source: BookingSource;
  count: number;
  /** Gross booking value for the channel (sum of totalAmount). */
  amount: number;
  /** Share of bookings (0–100). */
  share: number;
}

export function channelMix(bookings: Booking[]): ChannelSlice[] {
  const map = new Map<BookingSource, { count: number; amount: number }>();
  for (const b of bookings) {
    const cur = map.get(b.source) ?? { count: 0, amount: 0 };
    cur.count += 1;
    cur.amount += b.totalAmount ?? 0;
    map.set(b.source, cur);
  }
  const total = bookings.length || 1;
  return Array.from(map.entries())
    .map(([source, v]) => ({ source, count: v.count, amount: v.amount, share: (v.count / total) * 100 }))
    .sort((a, b) => b.count - a.count);
}

export interface UnitStatusSlice {
  status: UnitStatus;
  count: number;
  share: number;
}

export const UNIT_STATUS_ORDER: UnitStatus[] = ['available', 'occupied', 'reserved', 'cleaning', 'maintenance'];

export function unitStatusMix(units: Unit[]): UnitStatusSlice[] {
  const total = units.length || 1;
  return UNIT_STATUS_ORDER.map((status) => {
    const count = units.filter((u) => u.status === status).length;
    return { status, count, share: (count / total) * 100 };
  });
}

export interface PropertyPerformance {
  id: string;
  name: string;
  city: string;
  units: number;
  revenue: number;
  expenses: number;
  net: number;
  bookings: number;
  /** Share of the window's total revenue (0–100). */
  share: number;
  /** Revenue change vs the previous window; null without a baseline. */
  change: number | null;
}

export function rankProperties(
  properties: Property[],
  units: Unit[],
  current: Transaction[],
  previous: Transaction[] | null,
  bookings: Booking[],
): PropertyPerformance[] {
  const sum = (rows: Transaction[], id: string, type: Transaction['type']) =>
    rows.reduce((s, t) => (t.propertyId === id && t.type === type ? s + t.amount : s), 0);
  const totalRevenue = current.reduce((s, t) => (t.type === 'revenue' ? s + t.amount : s), 0) || 1;

  return properties
    .map((p) => {
      const revenue = sum(current, p.id, 'revenue');
      const expenses = sum(current, p.id, 'expense');
      const prevRevenue = previous ? sum(previous, p.id, 'revenue') : null;
      return {
        id: p.id,
        name: p.nameAr || p.name,
        city: p.city,
        units: units.filter((u) => u.propertyId === p.id).length,
        revenue,
        expenses,
        net: revenue - expenses,
        bookings: bookings.filter((b) => b.propertyId === p.id).length,
        share: (revenue / totalRevenue) * 100,
        change: percentChange(revenue, prevRevenue),
      };
    })
    .filter((p) => p.revenue > 0 || p.expenses > 0 || p.bookings > 0)
    .sort((a, b) => b.revenue - a.revenue);
}

export type InsightTone = 'positive' | 'negative' | 'warning' | 'neutral';

export interface Insight {
  id: string;
  tone: InsightTone;
  /** Short headline (what). */
  title: string;
  /** The entity the finding is about (a property or channel name) — kept
   *  out of the sentence so user data never blocks the sentence's
   *  translation. */
  subject?: string;
  /** One-line support. Only numeric holes, so the DOM translator's `#`
   *  pattern can serve the English copy. */
  detail: string;
  /** Formatted figures behind the finding (e.g. "4,000 → 5,000"). */
  metric?: string;
}

export interface InsightInput {
  totals: FinancialTotals;
  previous: FinancialTotals | null;
  properties: PropertyPerformance[];
  channels: ChannelSlice[];
  unitStatus: UnitStatusSlice[];
  tasks: Task[];
  /** Pre-formatted number/money helpers so the copy matches the UI locale. */
  fmt: { money: (n: number) => string; number: (n: number) => string; percent: (n: number) => string };
  labels: { source: (s: BookingSource) => string };
}

/**
 * Insights are plain rules over numbers the page already shows — no model,
 * no guesses. Each rule only fires when its data exists, and the list is
 * ordered so the most consequential finding comes first.
 */
export function buildInsights(input: InsightInput): Insight[] {
  const { totals, previous, properties, channels, unitStatus, tasks, fmt, labels } = input;
  const out: Insight[] = [];

  const revChange = previous ? percentChange(totals.revenue, previous.revenue) : null;
  if (revChange !== null && previous && (previous.revenue > 0 || totals.revenue > 0)) {
    const metric = `${fmt.money(previous.revenue)} → ${fmt.money(totals.revenue)}`;
    if (revChange <= -10) {
      out.push({
        id: 'revenue-drop',
        tone: 'negative',
        title: 'انخفاض ملحوظ في الإيرادات',
        detail: `تراجعت الإيرادات بنسبة ${fmt.percent(Math.abs(revChange))} مقارنة بالفترة السابقة`,
        metric,
      });
    } else if (revChange >= 10) {
      out.push({
        id: 'revenue-rise',
        tone: 'positive',
        title: 'نمو قوي في الإيرادات',
        detail: `ارتفعت الإيرادات بنسبة ${fmt.percent(revChange)} مقارنة بالفترة السابقة`,
        metric,
      });
    }
  }

  if (totals.revenue > 0 && totals.margin !== null) {
    const expenseRatio = (totals.expenses / totals.revenue) * 100;
    if (expenseRatio >= 50) {
      out.push({
        id: 'expense-ratio',
        tone: 'warning',
        title: 'المصروفات تستهلك نصف الإيرادات أو أكثر',
        detail: `نسبة المصروفات إلى الإيرادات ${fmt.percent(expenseRatio)} — هامش الربح الصافي ${fmt.percent(totals.margin)}`,
      });
    } else if (totals.margin >= 60) {
      out.push({
        id: 'healthy-margin',
        tone: 'positive',
        title: 'هامش ربح صحي',
        detail: `صافي الربح يمثل ${fmt.percent(totals.margin)} من الإيرادات خلال الفترة`,
      });
    }
  } else if (totals.revenue === 0 && totals.expenses > 0) {
    out.push({
      id: 'no-revenue',
      tone: 'negative',
      title: 'مصروفات بلا إيرادات مسجلة',
      detail: 'سُجلت مصروفات دون أي إيراد خلال الفترة',
      metric: fmt.money(totals.expenses),
    });
  }

  const top = properties[0];
  if (top && top.revenue > 0) {
    out.push({
      id: 'top-property',
      tone: 'positive',
      title: 'أعلى عقار أداءً',
      subject: top.name,
      detail: `${fmt.percent(top.share)} من إجمالي الإيرادات`,
      metric: fmt.money(top.revenue),
    });
  }
  const biggestMover = properties
    .filter((p) => p.change !== null && Math.abs(p.change) >= 15)
    .sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0))[0];
  if (biggestMover && biggestMover.change !== null && biggestMover.id !== top?.id) {
    const up = biggestMover.change > 0;
    out.push({
      id: 'biggest-mover',
      tone: up ? 'positive' : 'negative',
      title: up ? 'أكبر قفزة بين العقارات' : 'أكبر تراجع بين العقارات',
      subject: biggestMover.name,
      detail: up
        ? `ارتفاع ${fmt.percent(biggestMover.change)} في الإيرادات مقارنة بالفترة السابقة`
        : `انخفاض ${fmt.percent(Math.abs(biggestMover.change))} في الإيرادات مقارنة بالفترة السابقة`,
    });
  }
  const weakest = [...properties].filter((p) => p.net < 0).sort((a, b) => a.net - b.net)[0];
  if (weakest) {
    out.push({
      id: 'negative-property',
      tone: 'negative',
      title: 'عقار بصافي سالب',
      subject: weakest.name,
      detail: 'المصروفات تجاوزت الإيرادات خلال الفترة',
      metric: `${fmt.money(weakest.expenses)} / ${fmt.money(weakest.revenue)}`,
    });
  }

  const lead = channels[0];
  if (lead && channels.length > 1 && lead.share >= 60) {
    out.push({
      id: 'channel-concentration',
      tone: 'warning',
      title: 'اعتماد مرتفع على قناة واحدة',
      subject: labels.source(lead.source),
      detail: `تمثل ${fmt.percent(lead.share)} من الحجوزات — تنويع القنوات يقلل المخاطر`,
    });
  }

  const totalUnits = unitStatus.reduce((s, u) => s + u.count, 0);
  const inMaintenance = unitStatus.find((u) => u.status === 'maintenance')?.count ?? 0;
  if (totalUnits > 0 && inMaintenance / totalUnits >= 0.2) {
    out.push({
      id: 'units-maintenance',
      tone: 'warning',
      title: 'وحدات كثيرة خارج الخدمة للصيانة',
      detail: `${fmt.number(inMaintenance)} من ${fmt.number(totalUnits)} وحدة في حالة صيانة حالياً`,
    });
  }

  const openMaint = tasks.filter((t) => t.type === 'maintenance' && !isMaintenanceDone(t.status));
  const stale = openMaint.filter((t) => {
    const at = ms(t.createdAt);
    return !Number.isNaN(at) && Date.now() - at > 7 * 86_400_000;
  });
  if (stale.length > 0) {
    out.push({
      id: 'stale-maintenance',
      tone: 'warning',
      title: 'بلاغات صيانة مفتوحة منذ أكثر من أسبوع',
      detail: `${fmt.number(stale.length)} من ${fmt.number(openMaint.length)} بلاغ مفتوح تجاوز 7 أيام دون إغلاق`,
    });
  }

  return out;
}
