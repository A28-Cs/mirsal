import { describe, expect, it } from 'vitest';
import {
  bookingsIn,
  buildInsights,
  channelMix,
  percentChange,
  periodWindow,
  rankProperties,
  revenueTrend,
  summarizeFinancials,
  transactionsIn,
  unitStatusMix,
} from '@/lib/reports/analytics';
import type { Booking, Property, Task, Transaction, Unit } from '@/types';

const NOW = new Date(2026, 7, 21); // 21 Aug 2026

function tx(partial: Partial<Transaction> & Pick<Transaction, 'type' | 'amount' | 'date'>): Transaction {
  return {
    id: `t-${Math.random()}`,
    description: '',
    category: '',
    createdAt: partial.date,
    ...partial,
  } as Transaction;
}

function bk(partial: Partial<Booking> & Pick<Booking, 'checkIn' | 'source'>): Booking {
  return {
    id: `b-${Math.random()}`,
    unitId: 'u1',
    propertyId: 'p1',
    ownerId: 'o1',
    operatorId: 'op1',
    guestName: 'g',
    guestPhone: '',
    status: 'confirmed',
    checkOut: partial.checkIn,
    totalAmount: 100,
    commission: 0,
    createdAt: partial.checkIn,
    ...partial,
  } as Booking;
}

describe('periodWindow', () => {
  it('aligns to the calendar month with an equal previous window', () => {
    const w = periodWindow('month', NOW);
    expect(new Date(w.from)).toEqual(new Date(2026, 7, 1));
    expect(new Date(w.to)).toEqual(new Date(2026, 8, 1));
    expect(new Date(w.previous!.from)).toEqual(new Date(2026, 6, 1));
    expect(w.previous!.to).toBe(w.from);
  });
  it('quarter and year windows', () => {
    const q = periodWindow('quarter', NOW);
    expect(new Date(q.from)).toEqual(new Date(2026, 6, 1));
    expect(new Date(q.to)).toEqual(new Date(2026, 9, 1));
    const y = periodWindow('year', NOW);
    expect(new Date(y.from)).toEqual(new Date(2026, 0, 1));
    expect(new Date(y.previous!.from)).toEqual(new Date(2025, 0, 1));
  });
  it('all-time has no baseline and keeps every row', () => {
    const w = periodWindow('all', NOW);
    expect(w.previous).toBeNull();
    const rows = [tx({ type: 'revenue', amount: 5, date: '' })];
    expect(transactionsIn(rows, w.from, w.to)).toHaveLength(1);
  });
});

describe('summaries and comparisons', () => {
  const rows = [
    tx({ type: 'revenue', amount: 1000, date: '2026-08-05' }),
    tx({ type: 'expense', amount: 200, date: '2026-08-06' }),
    tx({ type: 'commission', amount: 100, date: '2026-08-07' }),
    tx({ type: 'revenue', amount: 500, date: '2026-07-15' }),
    tx({ type: 'settlement', amount: 999, date: '2026-08-08' }), // ignored
  ];
  const w = periodWindow('month', NOW);

  it('filters by window and sums only revenue/expense/commission', () => {
    const cur = summarizeFinancials(transactionsIn(rows, w.from, w.to), []);
    expect(cur).toMatchObject({ revenue: 1000, expenses: 200, commissions: 100, net: 700 });
    expect(cur.margin).toBe(70);
    const prev = summarizeFinancials(transactionsIn(rows, w.previous!.from, w.previous!.to), []);
    expect(prev.revenue).toBe(500);
    expect(percentChange(cur.revenue, prev.revenue)).toBe(100);
  });

  it('percentChange has no answer without a usable baseline', () => {
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
    expect(percentChange(10, null)).toBeNull();
    expect(percentChange(50, 100)).toBe(-50);
  });

  it('bookingsIn uses check-in', () => {
    const b = [bk({ checkIn: '2026-08-10', source: 'airbnb' }), bk({ checkIn: '2026-06-10', source: 'manual' })];
    expect(bookingsIn(b, w.from, w.to)).toHaveLength(1);
  });
});

describe('revenueTrend', () => {
  it('buckets a month by day and keeps empty days', () => {
    const w = periodWindow('month', NOW);
    const pts = revenueTrend([tx({ type: 'revenue', amount: 300, date: '2026-08-03' })], 'month', w, NOW);
    expect(pts).toHaveLength(31);
    expect(pts[2]).toMatchObject({ grain: 'day', revenue: 300, expenses: 0 });
  });
  it('buckets a year by month up to the current month only', () => {
    const w = periodWindow('year', NOW);
    const pts = revenueTrend([tx({ type: 'expense', amount: 40, date: '2026-06-10' })], 'year', w, NOW);
    expect(pts).toHaveLength(8); // Jan..Aug
    expect(pts[5]).toMatchObject({ grain: 'month', expenses: 40 });
  });
  it('all-time spans the data, capped at 12 months', () => {
    const w = periodWindow('all', NOW);
    const pts = revenueTrend(
      [tx({ type: 'revenue', amount: 1, date: '2024-01-01' }), tx({ type: 'revenue', amount: 2, date: '2026-06-01' })],
      'all',
      w,
      NOW,
    );
    expect(pts).toHaveLength(12);
    expect(pts[pts.length - 1].revenue).toBe(2);
  });
});

describe('mixes, ranking and insights', () => {
  const properties = [
    { id: 'p1', name: 'A', nameAr: 'أ', city: 'الرياض' },
    { id: 'p2', name: 'B', nameAr: 'ب', city: 'جدة' },
  ] as Property[];
  const units = [
    { id: 'u1', propertyId: 'p1', status: 'available' },
    { id: 'u2', propertyId: 'p1', status: 'maintenance' },
    { id: 'u3', propertyId: 'p2', status: 'occupied' },
  ] as Unit[];
  const cur = [
    tx({ type: 'revenue', amount: 800, date: '2026-08-01', propertyId: 'p1' }),
    tx({ type: 'revenue', amount: 200, date: '2026-08-02', propertyId: 'p2' }),
    tx({ type: 'expense', amount: 300, date: '2026-08-02', propertyId: 'p2' }),
  ];
  const prev = [tx({ type: 'revenue', amount: 400, date: '2026-07-01', propertyId: 'p1' })];
  const bookings = [
    bk({ checkIn: '2026-08-01', source: 'airbnb', propertyId: 'p1', totalAmount: 500 }),
    bk({ checkIn: '2026-08-02', source: 'airbnb', propertyId: 'p1', totalAmount: 300 }),
    bk({ checkIn: '2026-08-03', source: 'manual', propertyId: 'p2', totalAmount: 200 }),
  ];

  it('channelMix sorts by count with shares', () => {
    const mix = channelMix(bookings);
    expect(mix[0]).toMatchObject({ source: 'airbnb', count: 2, amount: 800 });
    expect(Math.round(mix[0].share)).toBe(67);
  });

  it('unitStatusMix always lists all five statuses', () => {
    const mix = unitStatusMix(units);
    expect(mix).toHaveLength(5);
    expect(mix.find((m) => m.status === 'maintenance')?.count).toBe(1);
  });

  it('rankProperties ranks by revenue with share and change', () => {
    const ranked = rankProperties(properties, units, cur, prev, bookings);
    expect(ranked.map((r) => r.id)).toEqual(['p1', 'p2']);
    expect(ranked[0]).toMatchObject({ revenue: 800, units: 2, bookings: 2, share: 80, change: 100 });
    expect(ranked[1].change).toBeNull();
    expect(ranked[1].net).toBe(-100);
  });

  it('buildInsights only fires rules the data supports', () => {
    const ranked = rankProperties(properties, units, cur, prev, bookings);
    const totals = summarizeFinancials(cur, bookings);
    const previous = summarizeFinancials(prev, []);
    const tasks: Task[] = [];
    const insights = buildInsights({
      totals,
      previous,
      properties: ranked,
      channels: channelMix(bookings),
      unitStatus: unitStatusMix(units),
      tasks,
      fmt: { money: (n) => `${n}`, number: (n) => `${n}`, percent: (n) => `${n.toFixed(1)}%` },
      labels: { source: (s) => s },
    });
    const ids = insights.map((i) => i.id);
    expect(ids).toContain('revenue-rise'); // 400 → 1000
    expect(ids).toContain('top-property');
    expect(ids).toContain('negative-property'); // p2 net -100
    expect(ids).toContain('channel-concentration'); // airbnb 67%
    expect(ids).toContain('units-maintenance'); // 1 of 3 ≥ 20%
    expect(ids).not.toContain('stale-maintenance');
    expect(ids).not.toContain('revenue-drop');
    const top = insights.find((i) => i.id === 'top-property')!;
    expect(top.subject).toBe('أ');
    // Sentences carry only numeric holes — user data rides in `subject`.
    expect(top.detail).not.toContain('أ ');
  });

  it('buildInsights is empty with no data', () => {
    const insights = buildInsights({
      totals: summarizeFinancials([], []),
      previous: null,
      properties: [],
      channels: [],
      unitStatus: unitStatusMix([]),
      tasks: [],
      fmt: { money: String, number: String, percent: String },
      labels: { source: (s) => s },
    });
    expect(insights).toEqual([]);
  });
});
