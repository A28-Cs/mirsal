'use client';

// Dashboard insight widgets (المرحلة 4 — إثراء لوحة التحكم).
//
// Three brand-styled widgets shown on the operational dashboard to match the
// official mockup:
//   1) توزيع مصادر الحجوزات (donut)  — bookings grouped by source.
//   2) أحدث الفواتير (recent invoices) — derived from revenue transactions.
//   3) أحدث الأنشطة (activity feed)   — synthesised from the latest bookings,
//      tasks and transactions, sorted by time.
//
// All data is derived deterministically from the store (no extra API needed).
// When dedicated /api/invoices or /api/activities endpoints land, only the
// useMemo derivations here need swapping.

import { useMemo } from 'react';
import { useAppStore } from '@/store';
import { bookingSourceConfig } from '@/lib/config';
import { useFormat } from '@/lib/time/useFormat';
import type { BookingSource } from '@/types';
import { sectionTitleCls, emptyStateCls, metricLabelCls, metaCls } from '@/components/ui/typography';
import {
  PieChart,
  Receipt,
  Activity,
  CalendarDays,
  ClipboardList,
  DollarSign,
  ArrowUpRight,
} from 'lucide-react';

const GOLD = '#C49A6C';

// Stable colour ramp (brand-aligned) for the donut segments, keyed by source.
const SOURCE_COLOR: Record<BookingSource, string> = {
  airbnb: '#CE4B4B',
  booking_com: '#2563EB',
  agoda: '#6D5BD0',
  expedia: '#B9802F',
  almatar: '#3BA776',
  // Was the Arabic label 'المسافر' — an invalid CSS colour, so the Almosafer
  // donut segment rendered with no fill.
  almosafer: '#0E9F6E',
  vrbo: '#1B62C4',
  other: '#7A7A8C',
  manual: '#9A9A9A',
};

type ActivityItem = {
  id: string;
  kind: 'booking' | 'task' | 'invoice';
  title: string;
  sub: string;
  at: string; // ISO
};

export default function DashboardInsights() {
  const { bookings, tasks, transactions, properties } = useAppStore();
  const fmt = useFormat();
  const fmtSAR = (n: number) => `${fmt.money(Math.round(n))}`;

  // 1) Bookings by source (donut)
  const sourceData = useMemo(() => {
    const counts = new Map<BookingSource, number>();
    for (const b of bookings) counts.set(b.source, (counts.get(b.source) ?? 0) + 1);
    const total = bookings.length || 1;
    return Array.from(counts.entries())
      .map(([source, count]) => ({
        source,
        count,
        pct: Math.round((count / total) * 100),
        label: bookingSourceConfig[source]?.label ?? source,
        color: SOURCE_COLOR[source] ?? GOLD,
      }))
      .sort((a, b) => b.count - a.count);
  }, [bookings]);

  const totalBookings = bookings.length;

  // Build the conic-gradient string for the donut from cumulative percentages.
  const donutGradient = useMemo(() => {
    if (sourceData.length === 0) return `${GOLD} 0 100%`;
    let acc = 0;
    const stops: string[] = [];
    for (const s of sourceData) {
      const start = acc;
      acc += s.pct;
      stops.push(`${s.color} ${start}% ${acc}%`);
    }
    // pad to 100% in case of rounding
    if (acc < 100) stops.push(`${sourceData[sourceData.length - 1].color} ${acc}% 100%`);
    return stops.join(', ');
  }, [sourceData]);

  // 2) Recent invoices (from revenue transactions)
  const invoices = useMemo(() => {
    const propName = (id?: string) => properties.find((p) => p.id === id)?.nameAr ?? 'عقار';
    return transactions
      .filter((t) => t.type === 'revenue')
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 5)
      .map((t, i) => ({
        id: t.id,
        number: `INV-${String(2401 + i)}`,
        propertyName: propName(t.propertyId),
        amount: t.amount,
        date: t.date,
      }));
  }, [transactions, properties]);

  // 3) Activity feed (latest bookings + tasks + invoices)
  const activities = useMemo<ActivityItem[]>(() => {
    const items: ActivityItem[] = [];
    for (const b of bookings.slice(0, 6)) {
      items.push({
        id: `b-${b.id}`,
        kind: 'booking',
        title: `حجز جديد · ${b.guestName}`,
        sub: `${bookingSourceConfig[b.source]?.label ?? b.source} · ${fmtSAR(b.totalAmount)}`,
        at: b.createdAt || b.checkIn,
      });
    }
    for (const t of tasks.slice(0, 6)) {
      items.push({
        id: `t-${t.id}`,
        kind: 'task',
        title: t.title,
        sub: t.type === 'cleaning' ? 'مهمة نظافة' : 'مهمة صيانة',
        at: t.scheduledDate,
      });
    }
    for (const tx of transactions.filter((x) => x.type === 'revenue').slice(0, 6)) {
      items.push({
        id: `i-${tx.id}`,
        kind: 'invoice',
        title: 'فاتورة مدفوعة',
        sub: `${tx.description || 'إيراد'} · ${fmtSAR(tx.amount)}`,
        at: tx.date,
      });
    }
    return items
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 7);
  }, [bookings, tasks, transactions]);

  const fmtDate = (iso: string) => fmt.with(iso, { day: 'numeric', month: 'short' });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* 1) Bookings-by-source donut */}
      <div className="bg-white rounded-xl border border-gray-100 p-6">
        <div className="flex items-center gap-2 mb-4">
          <PieChart size={18} style={{ color: GOLD }} />
          <h2 className={`${sectionTitleCls} text-gray-900`}>مصادر الحجوزات</h2>
        </div>
        {totalBookings === 0 ? (
          <p className={`${emptyStateCls} py-8 text-center`}>لا توجد حجوزات بعد</p>
        ) : (
          <div className="flex items-center gap-5">
            <div className="relative shrink-0" style={{ width: 120, height: 120 }}>
              <div
                className="w-full h-full rounded-full"
                style={{ background: `conic-gradient(${donutGradient})` }}
              />
              <div className="absolute inset-0 m-auto bg-white rounded-full flex flex-col items-center justify-center" style={{ width: 72, height: 72 }}>
                <span className="text-xl font-bold text-gray-900">{fmt.number(totalBookings)}</span>
                <span className={metricLabelCls}>حجز</span>
              </div>
            </div>
            <div className="flex-1 space-y-1.5 min-w-0">
              {sourceData.map((s) => (
                <div key={s.source} className="flex items-center gap-2 text-sm">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="text-gray-600 truncate flex-1">{s.label}</span>
                  <span className={metaCls}>{fmt.number(s.pct)}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2) Recent invoices */}
      <div className="bg-white rounded-xl border border-gray-100 p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Receipt size={18} style={{ color: GOLD }} />
            <h2 className={`${sectionTitleCls} text-gray-900`}>أحدث الفواتير</h2>
          </div>
          <a href="/financial" className="text-sm text-[#C49A6C] hover:underline">عرض الكل</a>
        </div>
        {invoices.length === 0 ? (
          <p className={`${emptyStateCls} py-8 text-center`}>لا توجد فواتير بعد</p>
        ) : (
          <div className="space-y-2">
            {invoices.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: '#F7F4EF' }}>
                    <Receipt size={15} style={{ color: GOLD }} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{inv.propertyName}</p>
                    <p className={metaCls} dir="ltr">{inv.number} · {fmtDate(inv.date)}</p>
                  </div>
                </div>
                <span className="text-sm font-bold text-gray-900 shrink-0">{fmtSAR(inv.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3) Activity feed */}
      <div className="bg-white rounded-xl border border-gray-100 p-6">
        <div className="flex items-center gap-2 mb-4">
          <Activity size={18} style={{ color: GOLD }} />
          <h2 className={`${sectionTitleCls} text-gray-900`}>أحدث الأنشطة</h2>
        </div>
        {activities.length === 0 ? (
          <p className={`${emptyStateCls} py-8 text-center`}>لا توجد أنشطة بعد</p>
        ) : (
          <div className="space-y-3">
            {activities.map((a) => {
              const Icon = a.kind === 'booking' ? CalendarDays : a.kind === 'task' ? ClipboardList : DollarSign;
              const tone =
                a.kind === 'booking' ? { bg: '#EAF1FB', fg: '#2563EB' }
                : a.kind === 'task' ? { bg: '#FFF4E6', fg: '#B9802F' }
                : { bg: '#E8F6EF', fg: '#3BA776' };
              return (
                <div key={a.id} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5" style={{ backgroundColor: tone.bg }}>
                    <Icon size={15} style={{ color: tone.fg }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{a.title}</p>
                    <p className={`${metaCls} truncate`}>{a.sub}</p>
                  </div>
                  <span className={`${metaCls} shrink-0 flex items-center gap-0.5`}>
                    <ArrowUpRight size={11} /> {fmtDate(a.at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
