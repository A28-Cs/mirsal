'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/store';
import { bookingSourceConfig } from '@/lib/config';
import { toDay, todayMs, msToDateStr, DAY_MS } from '@/lib/availability';
import {
  CalendarViewMode,
  weekDays as calWeekDays,
  shiftAnchor,
  viewTitle,
  AR_WEEKDAYS,
} from '@/lib/calendar-utils';
import { summarizeBookingPayments } from '@/lib/payments/amounts';
import { useFormat } from '@/lib/time/useFormat';
import { Booking, BookingStatus } from '@/types';
import {
  Calendar as CalendarIcon,
  LogIn,
  LogOut,
  X,
  Phone,
  MapPin,
  Plus,
  Pencil,
} from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { sectionTitleCls, modalTitleCls, badgeCls } from '@/components/ui/typography';

const monthNames = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const dayNames = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

const BLOCKING: BookingStatus[] = ['confirmed', 'checked_in'];

export default function CalendarView() {
  const { bookings, units, properties, payments } = useAppStore();
  const router = useRouter();
  const { Prev, Next } = useDirectionalIcons();
  const fmt = useFormat();
  const today = todayMs();
  // Calendar view mode: month grid (default) / week strip / single day.
  const [view, setView] = useState<CalendarViewMode>('month');

  // Navigate to the bookings page to create a new booking pre-filled for a day.
  // If the calendar is filtered to one property with a single unit, pass it too.
  const createOnDay = (ms: number) => {
    const date = msToDateStr(ms);
    let unitParam = '';
    if (filterProperty !== 'all') {
      const propUnits = units.filter((u) => u.propertyId === filterProperty);
      if (propUnits.length === 1) unitParam = `&unit=${propUnits[0].id}`;
    }
    router.push(`/bookings?new=1&date=${date}${unitParam}`);
  };

  // Open an existing booking on the bookings page (its details/edit flow).
  const openBooking = (b: Booking) => {
    router.push(`/bookings?booking=${b.id}`);
  };
  const [currentDate, setCurrentDate] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  // Anchor day (UTC midnight) used by the day/week views for navigation.
  const [anchorMs, setAnchorMs] = useState(() => todayMs());
  const [filterProperty, setFilterProperty] = useState<string>('all');
  const [selected, setSelected] = useState<Booking | null>(null);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay();

  // Bookings filtered by property + only blocking statuses (occupy the calendar).
  const activeBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (!BLOCKING.includes(b.status)) return false;
      if (filterProperty === 'all') return true;
      const u = units.find((x) => x.id === b.unitId);
      return u?.propertyId === filterProperty;
    });
  }, [bookings, units, filterProperty]);

  const paySummary = useMemo(() => {
    const m = new Map<string, { remainingMinor: number }>();
    bookings.forEach((b) => {
      const ps = payments
        .filter((p) => p.bookingId === b.id)
        .map((p) => ({ amount: p.amount, status: p.status }));
      m.set(b.id, { remainingMinor: summarizeBookingPayments(b.totalAmount, ps).remainingMinor });
    });
    return m;
  }, [bookings, payments]);

  // Bookings occupying a given day (night convention [checkIn, checkOut)).
  const getBookingsForDay = (day: number) => {
    const ms = Date.UTC(year, month, day);
    return activeBookings.filter((b) => ms >= toDay(b.checkIn) && ms < toDay(b.checkOut));
  };
  // Same, but for any UTC-midnight ms (used by the day/week views).
  const bookingsForMs = (ms: number) =>
    activeBookings.filter((b) => ms >= toDay(b.checkIn) && ms < toDay(b.checkOut));

  // Navigation adapts to the active view (month grid vs. day/week anchor).
  const goPrev = () => {
    if (view === 'month') setCurrentDate(new Date(year, month - 1, 1));
    else setAnchorMs((m) => shiftAnchor(m, view, -1));
  };
  const goNext = () => {
    if (view === 'month') setCurrentDate(new Date(year, month + 1, 1));
    else setAnchorMs((m) => shiftAnchor(m, view, 1));
  };
  const goToday = () => {
    const n = new Date();
    setCurrentDate(new Date(n.getFullYear(), n.getMonth(), 1));
    setAnchorMs(todayMs());
  };
  // Title reflects the active view (month name / week range / full day).
  const headerTitle =
    view === 'month' ? `${monthNames[month]} ${fmt.number(year, { useGrouping: false })}` : viewTitle(anchorMs, view);

  const days: (number | null)[] = [];
  for (let i = 0; i < firstDayOfMonth; i++) days.push(null);
  for (let i = 1; i <= daysInMonth; i++) days.push(i);

  // Agenda: arrivals & departures within the next 7 days (from real today).
  const agenda = useMemo(() => {
    const horizon = today + 7 * DAY_MS;
    const arrivals = activeBookings
      .filter((b) => toDay(b.checkIn) >= today && toDay(b.checkIn) <= horizon)
      .sort((a, b) => toDay(a.checkIn) - toDay(b.checkIn));
    const departures = activeBookings
      .filter((b) => toDay(b.checkOut) >= today && toDay(b.checkOut) <= horizon)
      .sort((a, b) => toDay(a.checkOut) - toDay(b.checkOut));
    return { arrivals, departures };
  }, [activeBookings, today]);

  const unitLabel = (b: Booking) => {
    const u = units.find((x) => x.id === b.unitId);
    const p = u ? properties.find((pp) => pp.id === u.propertyId) : null;
    return `${p?.nameAr ?? ''} — وحدة ${u?.unitNumber ?? ''}`;
  };

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <h3 className={`${sectionTitleCls} text-gray-900 flex items-center gap-2`}>
          <CalendarIcon size={20} className="text-[#C49A6C]" />
          التقويم الذكي
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {/* View switch: day / week / month */}
          <div className="lux-tabs">
            {([
              { key: 'day', label: 'يومي' },
              { key: 'week', label: 'أسبوعي' },
              { key: 'month', label: 'شهري' },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setView(tab.key)}
                className={`lux-tab cursor-pointer ${view === tab.key ? 'lux-tab-active' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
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
          <div className="flex items-center gap-1">
            <button onClick={goPrev} className="p-1.5 hover:bg-gray-100 rounded-lg cursor-pointer" aria-label="السابق">
              <Prev size={18} />
            </button>
            <span className="text-sm font-medium text-gray-700 min-w-[150px] text-center">
              {headerTitle}
            </span>
            <button onClick={goNext} className="p-1.5 hover:bg-gray-100 rounded-lg cursor-pointer" aria-label="التالي">
              <Next size={18} />
            </button>
          </div>
          <button
            onClick={goToday}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-600 hover:border-[#C49A6C] hover:text-[#2B2B2B] transition-colors cursor-pointer"
          >
            اليوم
          </button>
        </div>
      </div>

      {/* ---- Day view ---- */}
      {view === 'day' && (
        <BookingDayView
          anchorMs={anchorMs}
          today={today}
          bookings={bookingsForMs(anchorMs)}
          unitLabel={unitLabel}
          onSelect={setSelected}
          onCreate={createOnDay}
        />
      )}

      {/* ---- Week view ---- */}
      {view === 'week' && (
        <BookingWeekView
          anchorMs={anchorMs}
          today={today}
          bookingsForMs={bookingsForMs}
          unitLabel={unitLabel}
          onSelect={setSelected}
          onCreate={createOnDay}
        />
      )}

      {/* ---- Month view ---- */}
      {view === 'month' && (
      <>
      {/* Day Names */}
      <div className="grid grid-cols-7 gap-1 mb-2">
        {dayNames.map((day) => (
          <div key={day} className="text-center text-xs font-medium text-gray-400 py-2">
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1">
        {days.map((day, idx) => {
          if (!day) return <div key={idx} className="h-16 sm:h-24" />;

          const ms = Date.UTC(year, month, day);
          const dayBookings = getBookingsForDay(day);
          const isToday = ms === today;
          const isPast = ms < today;
          const weekday = new Date(ms).getUTCDay();
          const isWeekend = weekday === 5 || weekday === 6;

          const canCreate = !isPast;

          return (
            <div
              key={idx}
              className={`group relative h-16 sm:h-24 p-1 rounded-lg border transition-all overflow-hidden ${
                isToday
                  ? 'bg-[#C49A6C]/10 border-[#C49A6C]/40 ring-1 ring-[#C49A6C]/30'
                  : isWeekend
                  ? 'bg-gray-50/60 border-gray-100'
                  : 'border-gray-50 hover:border-gray-200'
              } ${canCreate ? 'hover:border-[#C49A6C]/40' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-medium ${
                    isToday ? 'text-[#C49A6C] font-bold' : isPast ? 'text-gray-300' : 'text-gray-600'
                  }`}
                >
                  {fmt.number(day)}
                </span>
                {dayBookings.length > 0 ? (
                  <span className="text-xs text-gray-400 hidden sm:inline">{fmt.number(dayBookings.length)}</span>
                ) : (
                  canCreate && (
                    <button
                      type="button"
                      onClick={() => createOnDay(ms)}
                      title="إضافة حجز في هذا اليوم"
                      aria-label={`إضافة حجز بتاريخ ${msToDateStr(ms)}`}
                      className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded text-[#2B2B2B] hover:bg-[var(--viora-primary)]/10 cursor-pointer"
                    >
                      <Plus size={12} />
                    </button>
                  )
                )}
              </div>
              <div className="mt-1 space-y-0.5">
                {dayBookings.slice(0, 2).map((booking) => {
                  const remaining = (paySummary.get(booking.id)?.remainingMinor ?? 0) > 0;
                  const isCheckIn = toDay(booking.checkIn) === ms;
                  return (
                    <button
                      key={booking.id}
                      type="button"
                      onClick={() => setSelected(booking)}
                      title={`${booking.guestName} — ${unitLabel(booking)}`}
                      className={`w-full text-start text-xs px-1 py-0.5 rounded truncate flex items-center gap-0.5 hover:brightness-95 cursor-pointer ${bookingSourceConfig[booking.source].color}`}
                    >
                      {isCheckIn && <LogIn size={8} className="shrink-0" />}
                      <span className="truncate flex-1">{booking.guestName.split(' ')[0]}</span>
                      {remaining && <span className="w-1 h-1 rounded-full bg-amber-600 shrink-0" title="عليه متبقٍ" />}
                    </button>
                  );
                })}
                {dayBookings.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setSelected(dayBookings[2])}
                    className="text-xs text-gray-400 hover:text-[#2B2B2B] cursor-pointer"
                  >
                    +{dayBookings.length - 2}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 pt-4 border-t border-gray-100">
        {Object.entries(bookingSourceConfig).map(([key, config]) => (
          <div key={key} className="flex items-center gap-1.5">
            <div className={`w-3 h-3 rounded-sm ${config.color.split(' ')[0]}`} />
            <span className="text-xs text-gray-500">{config.label}</span>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
          <span className="text-xs text-gray-500">عليه متبقٍ</span>
        </div>
      </div>

      {/* Agenda: next 7 days arrivals / departures */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5 pt-4 border-t border-gray-100">
        <AgendaList
          title="وصول خلال 7 أيام"
          icon={<LogIn size={15} className="text-emerald-600" />}
          items={agenda.arrivals}
          dateOf={(b) => b.checkIn}
          unitLabel={unitLabel}
          onSelect={setSelected}
          emptyText="لا وصولات قريبة"
        />
        <AgendaList
          title="مغادرة خلال 7 أيام"
          icon={<LogOut size={15} className="text-orange-600" />}
          items={agenda.departures}
          dateOf={(b) => b.checkOut}
          unitLabel={unitLabel}
          onSelect={setSelected}
          emptyText="لا مغادرات قريبة"
        />
      </div>

      {/* Quick details popover */}
      {selected && (
        <div className="fixed inset-0 bg-[#2B2B2B]/40 z-50 flex items-center justify-center p-4" onClick={() => setSelected(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b">
              <h4 className={`${modalTitleCls} text-gray-900`}>{selected.guestName}</h4>
              <button onClick={() => setSelected(null)} className="p-1.5 hover:bg-gray-100 rounded-lg" aria-label="إغلاق">
                <X size={18} />
              </button>
            </div>
            <div className="p-4 space-y-2 text-sm text-gray-600">
              <p className="flex items-center gap-2"><Phone size={14} /> {selected.guestPhone}</p>
              <p className="flex items-center gap-2"><MapPin size={14} /> {unitLabel(selected)}</p>
              <p className="flex items-center gap-2"><CalendarIcon size={14} /> {selected.checkIn} → {selected.checkOut}</p>
              <p>
                <span className={`px-2 py-0.5 rounded-full ${badgeCls} ${bookingSourceConfig[selected.source].color}`}>
                  {bookingSourceConfig[selected.source].label}
                </span>
              </p>
              <button
                type="button"
                onClick={() => openBooking(selected)}
                className="w-full flex items-center justify-center gap-2 mt-2 px-4 py-2 rounded-lg bg-[var(--viora-primary)] text-white text-sm font-medium hover:bg-[var(--viora-primary-dark)] cursor-pointer"
              >
                <Pencil size={14} /> تعديل الحجز
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AgendaList({
  title,
  icon,
  items,
  dateOf,
  unitLabel,
  onSelect,
  emptyText,
}: {
  title: string;
  icon: React.ReactNode;
  items: Booking[];
  dateOf: (b: Booking) => string;
  unitLabel: (b: Booking) => string;
  onSelect: (b: Booking) => void;
  emptyText: string;
}) {
  const fmt = useFormat();
  return (
    <div>
      <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5 mb-2">
        {icon} {title}
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-gray-300 py-2">{emptyText}</p>
      ) : (
        <div className="space-y-1.5">
          {items.slice(0, 4).map((b) => (
            <button
              key={b.id + dateOf(b)}
              type="button"
              onClick={() => onSelect(b)}
              className="w-full flex items-center justify-between gap-2 text-start bg-gray-50 hover:bg-gray-100 rounded-lg px-2.5 py-1.5 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-gray-800 truncate">{b.guestName}</p>
                <p className="text-xs text-gray-400 truncate">{unitLabel(b)}</p>
              </div>
              <span className="text-xs text-gray-500 whitespace-nowrap">{fmt.dateShort(dateOf(b))}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Booking day view: the stays occupying a single day ----
function BookingDayView({
  anchorMs, today, bookings, unitLabel, onSelect, onCreate,
}: {
  anchorMs: number;
  today: number;
  bookings: Booking[];
  unitLabel: (b: Booking) => string;
  onSelect: (b: Booking) => void;
  onCreate: (ms: number) => void;
}) {
  const fmt = useFormat();
  const dt = new Date(anchorMs);
  const isToday = anchorMs === today;
  const isPast = anchorMs < today;
  return (
    <div className="rounded-lg border border-gray-100 overflow-hidden">
      <div className={`flex items-center justify-between px-4 py-3 border-b border-gray-100 ${isToday ? 'bg-[#C49A6C]/10' : 'bg-gray-50'}`}>
        <div>
          <p className="text-sm font-semibold text-gray-700">
            {AR_WEEKDAYS[dt.getUTCDay()]} {fmt.number(dt.getUTCDate())} · {fmt.dateShort(anchorMs)}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">{fmt.number(bookings.length)} حجز مشغول</p>
        </div>
        {!isPast && (
          <button
            type="button"
            onClick={() => onCreate(anchorMs)}
            className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-[var(--viora-primary)] text-white hover:bg-[var(--viora-primary-dark)] cursor-pointer"
          >
            <Plus size={14} /> حجز جديد
          </button>
        )}
      </div>
      {bookings.length === 0 ? (
        <p className="text-sm text-gray-300 text-center py-10">لا حجوزات في هذا اليوم</p>
      ) : (
        <div className="divide-y divide-gray-50">
          {bookings.map((b) => {
            const isCheckIn = toDay(b.checkIn) === anchorMs;
            const isCheckOut = toDay(b.checkOut) === anchorMs;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onSelect(b)}
                className="w-full text-start flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors cursor-pointer"
              >
                {isCheckIn ? <LogIn size={16} className="text-emerald-600 shrink-0" />
                  : isCheckOut ? <LogOut size={16} className="text-orange-600 shrink-0" />
                  : <span className="w-2 h-2 rounded-full bg-gray-300 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-800 truncate">{b.guestName}</p>
                  <p className="text-xs text-gray-400 truncate">{unitLabel(b)}</p>
                </div>
                <span className={`px-2 py-0.5 rounded-full shrink-0 ${badgeCls} ${bookingSourceConfig[b.source].color}`}>
                  {bookingSourceConfig[b.source].label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- Booking week view: 7 day columns for the anchor week ----
function BookingWeekView({
  anchorMs, today, bookingsForMs, unitLabel, onSelect, onCreate,
}: {
  anchorMs: number;
  today: number;
  bookingsForMs: (ms: number) => Booking[];
  unitLabel: (b: Booking) => string;
  onSelect: (b: Booking) => void;
  onCreate: (ms: number) => void;
}) {
  const fmt = useFormat();
  const days = calWeekDays(anchorMs);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
      {days.map((ms) => {
        const dayB = bookingsForMs(ms);
        const isToday = ms === today;
        const isPast = ms < today;
        const dt = new Date(ms);
        return (
          <div key={ms} className={`group rounded-lg border p-2 min-h-[9rem] ${isToday ? 'border-[#C49A6C]/40 bg-[#C49A6C]/5' : 'border-gray-100'}`}>
            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-gray-100">
              <span className="text-xs font-semibold text-gray-500">{AR_WEEKDAYS[dt.getUTCDay()].replace('ال', '')}</span>
              <div className="flex items-center gap-1">
                <span className={`text-sm font-bold ${isToday ? 'text-[#C49A6C]' : 'text-gray-700'}`}>{fmt.number(dt.getUTCDate())}</span>
                {!isPast && (
                  <button
                    type="button"
                    onClick={() => onCreate(ms)}
                    aria-label="حجز جديد"
                    className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded text-[#2B2B2B] hover:bg-[var(--viora-primary)]/10 cursor-pointer"
                  >
                    <Plus size={12} />
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-1">
              {dayB.length === 0 ? (
                <p className="text-xs text-gray-300 py-2 text-center">—</p>
              ) : (
                dayB.map((b) => {
                  const isCheckIn = toDay(b.checkIn) === ms;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelect(b)}
                      title={`${b.guestName} — ${unitLabel(b)}`}
                      className={`w-full text-start text-xs px-1.5 py-1 rounded truncate flex items-center gap-1 hover:brightness-95 cursor-pointer ${bookingSourceConfig[b.source].color}`}
                    >
                      {isCheckIn && <LogIn size={9} className="shrink-0" />}
                      <span className="truncate flex-1">{b.guestName.split(' ')[0]}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
