'use client';

import { useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import { bookingSourceConfig } from '@/lib/config';
import {
  getUnitBusyBookings,
  toDay,
  todayMs,
  DAY_MS,
  msToDateStr,
} from '@/lib/availability';
import { summarizeBookingPayments } from '@/lib/payments/amounts';
import { useFormat } from '@/lib/time/useFormat';
import { Booking, UnitStatus } from '@/types';
import { CalendarRange, CircleDollarSign, AlertCircle, Wrench, Sparkles } from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { sectionTitleCls } from '@/components/ui/typography';

/**
 * Clear, palette-driven colors for each occupancy state shown in the grid.
 * These deliberately avoid dark/black surfaces (client palette policy) and use
 * distinct, easy-to-read hues so a manager can tell unit state at a glance:
 *   • available   → soft cream/green tint  (متاحة)
 *   • booked      → gold (brand)           (محجوزة) — the booking bar keeps its
 *                    per-source color; the "state" swatch below is for the legend
 *   • maintenance → amber/orange           (صيانة)
 *   • cleaning    → sky blue               (تنظيف)
 */
export const UNIT_STATE_STYLES: Record<
  'available' | 'booked' | 'maintenance' | 'cleaning',
  { dot: string; cell: string; label: string; text: string }
> = {
  available:   { dot: 'bg-emerald-400',  cell: '',                      label: 'متاحة',  text: 'text-emerald-700' },
  booked:      { dot: 'bg-[#C49A6C]',    cell: '',                      label: 'محجوزة', text: 'text-[#A87F50]' },
  maintenance: { dot: 'bg-amber-500',    cell: 'bg-amber-100/70',       label: 'صيانة',  text: 'text-amber-700' },
  cleaning:    { dot: 'bg-sky-400',      cell: 'bg-sky-100/70',         label: 'تنظيف',  text: 'text-sky-700' },
};

/** Whether a unit-level status blocks the unit for the whole period shown. */
function unitBlockState(status: UnitStatus): 'maintenance' | 'cleaning' | null {
  if (status === 'maintenance') return 'maintenance';
  if (status === 'cleaning') return 'cleaning';
  return null;
}

const MONTH_NAMES = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];
const WEEKDAY_SHORT = ['أحد', 'إثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];

/** UTC-midnight ms for a given Y/M/D. */
function dayMs(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day);
}

interface DayCell {
  day: number;
  ms: number;
  weekday: number;
  isToday: boolean;
  isPast: boolean;
  isWeekend: boolean;
}

export interface UnitCalendarGridProps {
  /** Called when a free day cell is clicked: pre-fill a new booking. */
  onCreate?: (unitId: string, date: string) => void;
  /** Called when a booked cell is clicked: open booking details. */
  onSelectBooking?: (booking: Booking) => void;
}

/**
 * Per-unit availability grid (channel-manager style).
 * Rows = units, columns = days of the selected month.
 * Each booked night is colored by its booking source. Supports filtering by
 * property / unit / source, shows per-booking payment status, marks today &
 * past days, highlights turnover (same-day check-out → check-in) cells, and is
 * fully interactive (click a free day to book, click a stay to open it).
 */
export default function UnitCalendarGrid({ onCreate, onSelectBooking }: UnitCalendarGridProps) {
  const { bookings, units, properties, payments } = useAppStore();
  const { Prev, Next } = useDirectionalIcons();
  const fmt = useFormat();
  const today = todayMs();
  // Anchor on the real current month.
  const [cursor, setCursor] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });

  // Filters
  const [filterProperty, setFilterProperty] = useState<string>('all');
  const [filterSource, setFilterSource] = useState<string>('all');

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const dayCells: DayCell[] = useMemo(() => {
    const cells: DayCell[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ms = dayMs(year, month, d);
      const weekday = new Date(ms).getUTCDay();
      cells.push({
        day: d,
        ms,
        weekday,
        isToday: ms === today,
        isPast: ms < today,
        isWeekend: weekday === 5 || weekday === 6, // Fri/Sat
      });
    }
    return cells;
  }, [year, month, daysInMonth, today]);

  // Payment summary per booking (for the little money dot on each stay).
  const paySummaryByBooking = useMemo(() => {
    const m = new Map<string, { paidMinor: number; remainingMinor: number }>();
    bookings.forEach((b) => {
      const ps = payments
        .filter((p) => p.bookingId === b.id)
        .map((p) => ({ amount: p.amount, status: p.status }));
      const s = summarizeBookingPayments(b.totalAmount, ps);
      m.set(b.id, { paidMinor: s.paidMinor, remainingMinor: s.remainingMinor });
    });
    return m;
  }, [bookings, payments]);

  // Units after the property filter.
  const visibleUnits = useMemo(() => {
    let list = units;
    if (filterProperty !== 'all') {
      list = list.filter((u) => u.propertyId === filterProperty);
    }
    return [...list].sort((a, b) => {
      const pa = properties.find((p) => p.id === a.propertyId)?.nameAr || '';
      const pb = properties.find((p) => p.id === b.propertyId)?.nameAr || '';
      if (pa !== pb) return pa.localeCompare(pb, 'ar');
      return a.unitNumber.localeCompare(b.unitNumber, 'ar', { numeric: true });
    });
  }, [units, properties, filterProperty]);

  // Pre-compute, per unit, the busy bookings (confirmed/checked_in only),
  // honoring the source filter.
  const unitBusy = useMemo(() => {
    const map = new Map<string, Booking[]>();
    visibleUnits.forEach((u) => {
      let list = getUnitBusyBookings(bookings, u.id);
      if (filterSource !== 'all') list = list.filter((b) => b.source === filterSource);
      map.set(u.id, list);
    });
    return map;
  }, [bookings, visibleUnits, filterSource]);

  const prevMonth = () => setCursor(new Date(year, month - 1, 1));
  const nextMonth = () => setCursor(new Date(year, month + 1, 1));
  const goToday = () => {
    const n = new Date();
    setCursor(new Date(n.getFullYear(), n.getMonth(), 1));
  };

  /**
   * For a given unit + day, find the booking occupying that night.
   * Nights are [checkIn, checkOut) — the checkout day is free.
   */
  const bookingOnDay = (unitId: string, ms: number): Booking | null => {
    const list = unitBusy.get(unitId) || [];
    for (const b of list) {
      const start = toDay(b.checkIn);
      const end = toDay(b.checkOut);
      if (ms >= start && ms < end) return b;
    }
    return null;
  };

  // Whether a unit's stay checks OUT on this exact day (turnover marker).
  const checkoutOnDay = (unitId: string, ms: number): boolean => {
    const list = unitBusy.get(unitId) || [];
    return list.some((b) => toDay(b.checkOut) === ms);
  };

  // Occupancy % for the visible month across visible units.
  const occupancyPct = useMemo(() => {
    const totalSlots = visibleUnits.length * daysInMonth;
    if (totalSlots === 0) return 0;
    let booked = 0;
    visibleUnits.forEach((u) => {
      dayCells.forEach((c) => {
        if (bookingOnDay(u.id, c.ms)) booked++;
      });
    });
    return Math.round((booked / totalSlots) * 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleUnits, dayCells, daysInMonth, unitBusy]);

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
        <h3 className={`${sectionTitleCls} text-gray-900 flex items-center gap-2`}>
          <CalendarRange size={20} className="text-[#C49A6C]" />
          شبكة الإشغال — حسب الوحدة
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {/* Filters */}
          <select
            value={filterProperty}
            onChange={(e) => setFilterProperty(e.target.value)}
            aria-label="فلترة حسب العقار"
            className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
          >
            <option value="all">كل العقارات</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.nameAr}</option>
            ))}
          </select>
          <select
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value)}
            aria-label="فلترة حسب المصدر"
            className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
          >
            <option value="all">كل المصادر</option>
            {Object.entries(bookingSourceConfig).map(([key, c]) => (
              <option key={key} value={key}>{c.label}</option>
            ))}
          </select>

          {/* Month nav */}
          <div className="flex items-center gap-1">
            <button onClick={prevMonth} className="p-1.5 hover:bg-gray-100 rounded-lg" aria-label="الشهر السابق">
              <Prev size={18} />
            </button>
            <span className="text-sm font-medium text-gray-700 min-w-[100px] text-center">
              {MONTH_NAMES[month]} {fmt.number(year, { useGrouping: false })}
            </span>
            <button onClick={nextMonth} className="p-1.5 hover:bg-gray-100 rounded-lg" aria-label="الشهر التالي">
              <Next size={18} />
            </button>
          </div>
          <button
            onClick={goToday}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-600 hover:border-[#C49A6C] hover:text-[#2B2B2B] transition-colors"
          >
            اليوم
          </button>
        </div>
      </div>

      {/* Occupancy bar */}
      <div className="flex items-center gap-3 mb-4">
        <span className="text-xs text-gray-500 whitespace-nowrap">نسبة الإشغال للشهر</span>
        <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-l from-[#C49A6C] to-[var(--viora-primary-dark)] rounded-full transition-all"
            style={{ width: `${occupancyPct}%` }}
          />
        </div>
        <span className="text-sm font-bold text-[#2B2B2B] min-w-[42px] text-end">{fmt.number(occupancyPct)}%</span>
      </div>

      {/* Scrollable grid */}
      <div className="overflow-x-auto -mx-1 px-1">
        <div className="min-w-max">
          {/* Day header row */}
          <div className="flex border-b border-gray-100">
            <div className="w-40 sm:w-44 shrink-0 px-2 py-2 text-xs font-medium text-gray-400 bg-white sticky start-0 z-10">
              الوحدة
            </div>
            {dayCells.map((c) => (
              <div
                key={c.day}
                className={`w-9 shrink-0 text-center py-1 ${c.isWeekend ? 'bg-gray-50' : ''} ${
                  c.isToday ? 'bg-[#C49A6C]/10' : ''
                }`}
              >
                <div className="text-xs text-gray-400">{WEEKDAY_SHORT[c.weekday]}</div>
                <div
                  className={`text-xs font-medium ${
                    c.isToday ? 'text-[#C49A6C] font-bold' : c.isPast ? 'text-gray-300' : 'text-gray-600'
                  }`}
                >
                  {fmt.number(c.day)}
                </div>
              </div>
            ))}
          </div>

          {/* Unit rows */}
          {visibleUnits.map((unit) => {
            const prop = properties.find((p) => p.id === unit.propertyId);
            const blockState = unitBlockState(unit.status);
            return (
              <div key={unit.id} className="flex border-b border-gray-50 hover:bg-gray-50/50">
                <div className="w-40 sm:w-44 shrink-0 px-2 py-2 bg-white sticky start-0 z-10 border-e border-gray-50">
                  <p className="text-xs font-medium text-gray-900 truncate">
                    {prop?.nameAr || 'عقار'}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs text-gray-400">وحدة {unit.unitNumber}</p>
                    {blockState && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-xs font-medium px-1.5 py-0.5 rounded-full ${UNIT_STATE_STYLES[blockState].cell} ${UNIT_STATE_STYLES[blockState].text}`}
                        title={`حالة الوحدة: ${UNIT_STATE_STYLES[blockState].label}`}
                      >
                        {blockState === 'maintenance' ? <Wrench size={9} /> : <Sparkles size={9} />}
                        {UNIT_STATE_STYLES[blockState].label}
                      </span>
                    )}
                  </div>
                </div>
                {dayCells.map((c) => {
                  const booking = bookingOnDay(unit.id, c.ms);
                  const prevBusy =
                    booking && bookingOnDay(unit.id, c.ms - DAY_MS)?.id === booking.id;
                  const nextBusy =
                    booking && bookingOnDay(unit.id, c.ms + DAY_MS)?.id === booking.id;
                  const colorClass = booking ? bookingSourceConfig[booking.source].color : '';
                  const isTurnover = checkoutOnDay(unit.id, c.ms);
                  const pay = booking ? paySummaryByBooking.get(booking.id) : undefined;
                  const isCheckIn = booking && toDay(booking.checkIn) === c.ms;

                  if (booking) {
                    const remaining = pay && pay.remainingMinor > 0;
                    return (
                      <div
                        key={c.day}
                        className={`w-9 h-10 shrink-0 flex items-center justify-center ${
                          c.isToday ? 'bg-[#C49A6C]/5' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectBooking?.(booking)}
                          title={
                            `${booking.guestName} (${bookingSourceConfig[booking.source].label})\n` +
                            `${fmt.dateShort(booking.checkIn)} → ${fmt.dateShort(booking.checkOut)}\n` +
                            (pay
                              ? `مدفوع: ${fmt.number(Math.round(pay.paidMinor / 100))} • متبقٍ: ${fmt.money(Math.round(pay.remainingMinor / 100))}`
                              : '')
                          }
                          aria-label={`حجز ${booking.guestName} في وحدة ${unit.unitNumber}`}
                          className={`relative h-6 w-full ${colorClass} ${onSelectBooking ? 'cursor-pointer hover:brightness-95' : ''} ${
                            prevBusy ? '' : 'rounded-r-md'
                          } ${nextBusy ? '' : 'rounded-l-md'} flex items-center justify-center`}
                        >
                          {/* Money indicator on the check-in cell */}
                          {isCheckIn && (
                            <CircleDollarSign
                              size={11}
                              className={remaining ? 'text-amber-700' : 'text-green-700'}
                            />
                          )}
                        </button>
                      </div>
                    );
                  }

                  // Free cell. If the unit is under maintenance/cleaning, show
                  // that state clearly (colored tint + icon) and disable booking.
                  const stateStyle = blockState ? UNIT_STATE_STYLES[blockState] : null;
                  const canBook = !c.isPast && !!onCreate && !blockState;
                  return (
                    <div
                      key={c.day}
                      className={`w-9 h-10 shrink-0 flex items-center justify-center ${
                        stateStyle ? stateStyle.cell : c.isWeekend ? 'bg-gray-50/60' : ''
                      } ${c.isToday ? 'bg-[#C49A6C]/5' : ''}`}
                    >
                      <button
                        type="button"
                        disabled={!canBook}
                        onClick={() => canBook && onCreate?.(unit.id, msToDateStr(c.ms))}
                        title={blockState ? `حالة الوحدة: ${stateStyle!.label}` : undefined}
                        aria-label={
                          blockState
                            ? `وحدة ${unit.unitNumber} — ${stateStyle!.label}`
                            : `إضافة حجز في وحدة ${unit.unitNumber} بتاريخ ${msToDateStr(c.ms)}`
                        }
                        className={`h-7 w-7 rounded-md flex items-center justify-center group ${
                          canBook ? 'cursor-pointer hover:bg-[var(--viora-primary)]/10' : 'cursor-default'
                        }`}
                      >
                        {blockState ? (
                          blockState === 'maintenance' ? (
                            <Wrench size={12} className="text-amber-600" />
                          ) : (
                            <Sparkles size={12} className="text-sky-500" />
                          )
                        ) : isTurnover ? (
                          <span title="يوم مغادرة" className="h-1.5 w-1.5 rounded-full bg-orange-300" />
                        ) : (
                          <span
                            className={`h-1.5 w-1.5 rounded-full bg-emerald-300 ${
                              canBook ? 'group-hover:bg-[var(--viora-primary-dark)] group-hover:scale-150 transition-all' : ''
                            }`}
                          />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}

          {visibleUnits.length === 0 && (
            <div className="py-10 text-center text-sm text-gray-400 flex flex-col items-center gap-2">
              <AlertCircle size={28} className="text-gray-300" />
              لا توجد وحدات مطابقة للفلاتر
            </div>
          )}
        </div>
      </div>

      {/* Legend — unit states (clear palette colors) */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-5 pt-4 border-t border-gray-100">
        <span className="text-xs text-gray-400">حالة الوحدة:</span>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          <span className="text-xs text-gray-500">متاحة</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#C49A6C]" />
          <span className="text-xs text-gray-500">محجوزة</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Wrench size={12} className="text-amber-600" />
          <span className="text-xs text-gray-500">صيانة</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Sparkles size={12} className="text-sky-500" />
          <span className="text-xs text-gray-500">تنظيف</span>
        </div>
      </div>

      {/* Legend — booking source */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
        <span className="text-xs text-gray-400">المصدر:</span>
        {Object.entries(bookingSourceConfig).map(([key, config]) => (
          <div key={key} className="flex items-center gap-1.5">
            <div className={`w-4 h-3 rounded-sm ${config.color.split(' ')[0]}`} />
            <span className="text-xs text-gray-500">{config.label}</span>
          </div>
        ))}
        <span className="w-px h-4 bg-gray-200 mx-1" />
        <div className="flex items-center gap-1.5">
          <CircleDollarSign size={12} className="text-green-700" />
          <span className="text-xs text-gray-500">مدفوع كامل</span>
        </div>
        <div className="flex items-center gap-1.5">
          <CircleDollarSign size={12} className="text-amber-700" />
          <span className="text-xs text-gray-500">عليه متبقٍ</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-orange-300" />
          <span className="text-xs text-gray-500">يوم مغادرة</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-gray-200" />
          <span className="text-xs text-gray-500">متاحة (انقر للحجز)</span>
        </div>
      </div>
    </div>
  );
}
