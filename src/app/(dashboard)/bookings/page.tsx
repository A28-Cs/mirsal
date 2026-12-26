'use client';

import { useState, useMemo, useEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAppStore } from '@/store';
import { bookingSourceConfig } from '@/lib/config';
import { 
  Plus, 
  Search, 
  Calendar, 
  MapPin,
  Phone,
  Clock,
  X,
  Check,
  AlertTriangle,
  List,
  CalendarRange,
  CreditCard,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Trash2,
  Wallet,
  CalendarClock,
  BedDouble,
  CheckCircle2,
  Moon,
  Users,
  ArrowUpLeft,
  RefreshCw,
  Mail,
  Building2,
  StickyNote,
  KeyRound,
  Link2,
  Percent,
} from 'lucide-react';
import { Booking, BookingSource, BookingStatus, ChannelPlatform, Payment, PaymentType } from '@/types';
import { api, type ApiError } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import { formatNumber } from '@/lib/time/datetime';
import { validateDates, toDay, todayMs, computeNights } from '@/lib/availability';
import { summarizeBookingPayments } from '@/lib/payments/amounts';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PhoneInput from '@/components/ui/PhoneInput';
import { phoneMatches } from '@/lib/phone';
import PageHero from '@/components/ui/PageHero';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import SearchableSelect from '@/components/ui/SearchableSelect';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import { buildUnitOptions } from '@/lib/unit-options';
import { labelCls, modalTitleCls, cardTitleCls, badgeCls, emptyStateCls } from '@/components/ui/typography';
import { confirmDialog } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';

// Timeline categories for the booking list. Instead of a flat status filter we
// group stays by where they sit relative to "today" so operators can see what
// needs attention now (active), what's coming (upcoming) and history (completed).
type BookingTimeline = 'upcoming' | 'active' | 'completed';

/**
 * Classify a booking into a timeline bucket relative to today (UTC-midnight
 * anchored, matching the availability engine). Cancelled and checked-out stays
 * are always "completed"; a checked-in guest is "active"; otherwise the dates
 * decide (today within the stay → active, stay in the future → upcoming, stay
 * already ended → completed).
 */
function timelineOf(booking: Booking): BookingTimeline {
  if (booking.status === 'cancelled' || booking.status === 'checked_out') {
    return 'completed';
  }
  if (booking.status === 'checked_in') return 'active';
  const now = todayMs();
  const ci = toDay(booking.checkIn);
  const co = toDay(booking.checkOut);
  if (now < ci) return 'upcoming';
  if (now >= co) return 'completed';
  return 'active';
}

/**
 * Brand identity per booking source — the coloured square, the platform blurb
 * shown on the card, and (for sources that are real distribution channels) the
 * ChannelPlatform key used to find the unit's channel link so the card's sync
 * toggle drives the actual integration. Colours/initials mirror the channels
 * page's PLATFORM_BRAND so both pages read as one system.
 */
const SOURCE_BRAND: Record<
  BookingSource,
  { color: string; initial: string; description: string; platform?: ChannelPlatform }
> = {
  booking_com: {
    color: '#003580',
    initial: 'B.',
    description: 'أكبر منصة حجوزات عالمية — مزامنة فورية للتقويم والأسعار.',
    platform: 'booking_com',
  },
  airbnb: {
    color: '#FF385C',
    initial: 'A',
    description: 'منصة الإقامات الفريدة — مزامنة عبر iCal و API.',
    platform: 'airbnb',
  },
  agoda: {
    color: '#EA580C',
    initial: 'Ag',
    description: 'منصة آسيا الرائدة — حجوزات فندقية وشقق مخدومة.',
    platform: 'agoda',
  },
  expedia: {
    color: '#FFC72C',
    initial: 'Ex',
    description: 'شبكة Expedia العالمية — Hotels.com، Vrbo، وغيرها.',
    platform: 'expedia',
  },
  vrbo: {
    color: '#0EA5A4',
    initial: 'V',
    description: 'منصة الإجازات العائلية — إقامات كاملة الوحدة.',
    platform: 'vrbo',
  },
  almosafer: {
    color: '#7C3AED',
    initial: 'م',
    description: 'المسافر — أكبر منصة سفر سعودية للإقامة والطيران.',
    platform: 'almosafer',
  },
  almatar: {
    color: '#16A34A',
    initial: 'ط',
    description: 'المطار — منصة سعودية للسفر والإقامة قصيرة الأجل.',
  },
  other: {
    color: '#6E6E6E',
    initial: '؟',
    description: 'قناة توزيع أخرى مرتبطة بالنظام.',
    platform: 'other',
  },
  manual: {
    color: '#C49A6C',
    initial: 'ي',
    description: 'حجز مباشر سُجّل يدوياً داخل VIORA — بلا عمولة منصة.',
  },
};


const statusLabels: Record<BookingStatus, { label: string; color: string }> = {
  confirmed: { label: 'مؤكد', color: 'lux-badge-blue' },
  checked_in: { label: 'وصل', color: 'lux-badge-green' },
  checked_out: { label: 'غادر', color: 'lux-badge-gray' },
  cancelled: { label: 'ملغي', color: 'lux-badge-red' },
};

const timelineLabels: Record<BookingTimeline, string> = {
  upcoming: 'حجز قادم',
  active: 'إقامة حالية',
  completed: 'إقامة منتهية',
};

function BookingsPageContent() {
  const { bookings, currentUser, deleteBooking } = useAppStore();
  const fmt = useFormat();
  // Editing/deleting a booking is restricted to the admin only (per policy);
  // operators can still create bookings but not edit/delete existing ones.
  const canManage = currentUser?.role === 'admin';
  const [showAddModal, setShowAddModal] = useState(false);
  // When the user clicks a free day in the grid, pre-fill the new-booking form.
  const [prefill, setPrefill] = useState<{ unitId: string; checkIn: string } | null>(null);
  // When the user clicks a stay in the grid, open its details.
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  // When the user clicks "edit" in the details modal, open the form in edit mode.
  const [editBooking, setEditBooking] = useState<Booking | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSource, setFilterSource] = useState<BookingSource | 'all'>('all');
  // Timeline-based tabs replace the old status dropdown: bookings are grouped by
  // where the stay sits relative to today (upcoming / active / completed).
  const [timelineTab, setTimelineTab] = useState<BookingTimeline | 'all'>('all');

  const openCreate = (prefillData?: { unitId: string; checkIn: string }) => {
    setPrefill(prefillData ?? null);
    setShowAddModal(true);
  };

  // Deep-link support: the dashboard "Smart Calendar" links here with query
  // params to open the create flow pre-filled, or to focus an existing booking.
  //   ?new=1&date=YYYY-MM-DD&unit=<unitId>   → open create modal (pre-filled)
  //   ?booking=<bookingId>                    → open that booking's details
  const searchParams = useSearchParams();
  const router = useRouter();
  useEffect(() => {
    const newFlag = searchParams.get('new');
    const date = searchParams.get('date');
    const unit = searchParams.get('unit');
    const bookingId = searchParams.get('booking');
    if (!newFlag && !bookingId) return;

    // Defer the state updates out of the effect body so they don't trigger a
    // synchronous cascading render; this is a one-shot deep-link handler.
    queueMicrotask(() => {
      if (bookingId) {
        const b = bookings.find((x) => x.id === bookingId);
        if (b) setSelectedBooking(b);
      } else if (newFlag) {
        setPrefill(date ? { unitId: unit ?? '', checkIn: date } : null);
        setShowAddModal(true);
      }
      // Clear the params so refresh/back doesn't re-trigger the modal.
      router.replace('/bookings');
    });
    // Only react to the initial query string; bookings load via hydrate().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, bookings.length]);

  const filteredBookings = bookings.filter(b => {
    const matchesSearch =
      b.guestName.includes(searchQuery) || (!!searchQuery && phoneMatches(b.guestPhone, searchQuery));
    const matchesSource = filterSource === 'all' || b.source === filterSource;
    const matchesTimeline = timelineTab === 'all' || timelineOf(b) === timelineTab;
    return matchesSearch && matchesSource && matchesTimeline;
  });

  // Live counts per timeline bucket for the tab badges (search + source aware so
  // the numbers always reflect what the user would actually see on that tab).
  const timelineCounts = useMemo(() => {
    const base = bookings.filter(b => {
      const matchesSearch =
      b.guestName.includes(searchQuery) || (!!searchQuery && phoneMatches(b.guestPhone, searchQuery));
      const matchesSource = filterSource === 'all' || b.source === filterSource;
      return matchesSearch && matchesSource;
    });
    return {
      all: base.length,
      upcoming: base.filter(b => timelineOf(b) === 'upcoming').length,
      active: base.filter(b => timelineOf(b) === 'active').length,
      completed: base.filter(b => timelineOf(b) === 'completed').length,
    };
  }, [bookings, searchQuery, filterSource]);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filteredBookings, 9);

  const handleDeleteBooking = async (booking: Booking) => {
    const ok = await confirmDialog({
      title: 'حذف الحجز؟',
      subject: booking.guestName,
      message: 'سيُحذف الحجز نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف الحجز',
      tone: 'destructive',
    });
    if (!ok) return;

    deleteBooking(booking.id).catch(async (err) => {
      const apiErr = err as ApiError;
      if (apiErr.message !== 'booking_has_financial_records') return; // already reported by the store
      const paidPayments = Number(apiErr.details?.paidPayments ?? 0);
      const transactions = Number(apiErr.details?.transactions ?? 0);
      const forced = await confirmDialog({
        title: 'الحجز مرتبط بسجلات مالية',
        message: (
          <>
            {`مرتبط بـ ${fmt.number(paidPayments)} دفعة مسددة و${fmt.number(transactions)} حركة مالية.`}
            {' '}
            سيُفصل هذا الحجز عن تلك السجلات نهائياً. لا يمكن التراجع.
          </>
        ),
        confirmLabel: 'حذف الحجز رغم ذلك',
        tone: 'destructive',
      });
      if (forced) deleteBooking(booking.id, { force: true }).catch(() => undefined); // already reported by the store
    });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge="مركز الحجوزات"
        badgeIcon={CalendarRange}
        title="إدارة الحجوزات"
        description="استقبال وإدارة حجوزات الضيوف من جميع المنصات"
        actions={
          <button onClick={() => openCreate()} className="lux-btn">
            <Plus size={18} />
            <span>حجز جديد</span>
          </button>
        }
      />

      {/* Timeline KPI strip — reference-style stat cards double as filters
          (same pattern as the maintenance page's priority tiles). */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {([
          { key: 'all', label: 'كل الحجوزات', icon: List, tone: 'gold' as const },
          { key: 'upcoming', label: 'القادمة', icon: CalendarClock, tone: 'info' as const },
          { key: 'active', label: 'الحالية', icon: BedDouble, tone: 'success' as const },
          { key: 'completed', label: 'المنتهية', icon: CheckCircle2, tone: 'gold' as const },
        ] as const).map(({ key, label, icon, tone }) => {
          const active = timelineTab === key;
          return (
            <div key={key} className={active ? 'rounded-[0.875rem] ring-2 ring-viora-gold' : ''}>
              <StatCard
                label={label}
                value={fmt.number(timelineCounts[key])}
                icon={icon}
                tone={tone}
                onClick={() => { setTimelineTab(key); setPage(1); }}
              />
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <SectionCard>
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-viora-gold" size={18} />
            <input
              type="text"
              placeholder="بحث باسم الضيف أو رقم الجوال…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="lux-input w-full ps-10 pe-4"
            />
          </div>
          <select
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value as BookingSource | 'all')}
            className="lux-input"
          >
            <option value="all">جميع المصادر</option>
            <option value="airbnb">Airbnb</option>
            <option value="booking_com">Booking.com</option>
            <option value="agoda">Agoda</option>
            <option value="expedia">Expedia</option>
            <option value="almatar">المطار</option>
            <option value="manual">يدوي</option>
          </select>
        </div>
      </SectionCard>

      {/* Bookings grid — one square card per booking, following the reference
          channel-card anatomy (brand square + commission, platform blurb,
          3-stat box, auto-sync switch + مزامنة الآن). */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {pageItems.map(booking => (
          <BookingCard
            key={booking.id}
            booking={booking}
            canManage={canManage}
            onOpen={() => setSelectedBooking(booking)}
            onEdit={() => setEditBooking(booking)}
            onDelete={() => handleDeleteBooking(booking)}
          />
        ))}
      </div>
      {pageItems.length === 0 && (
        <SectionCard>
          <div className={`py-10 text-center ${emptyStateCls}`}>
            لا توجد حجوزات مطابقة للبحث أو الفلاتر.
          </div>
        </SectionCard>
      )}
      <Pagination page={page} totalPages={totalPages} onChange={setPage} total={total} rangeStart={rangeStart} rangeEnd={rangeEnd} />

      {/* Sync log (reference: channels page's "سجل المزامنة") — the real
          history of channel-link syncs behind every card's "مزامنة الآن". */}
      <SyncLogSection />

      {/* Add Booking Modal */}
      {showAddModal && (
        <AddBookingModal
          prefill={prefill}
          onClose={() => {
            setShowAddModal(false);
            setPrefill(null);
          }}
        />
      )}

      {/* Edit Booking Modal */}
      {editBooking && (
        <AddBookingModal
          editBooking={editBooking}
          onClose={() => setEditBooking(null)}
        />
      )}

      {/* Booking details (opened from the grid or list) */}
      {selectedBooking && (
        <BookingDetailsModal
          booking={selectedBooking}
          onClose={() => setSelectedBooking(null)}
          onEdit={
            canManage
              ? (b) => {
                  setSelectedBooking(null);
                  setEditBooking(b);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/**
 * Recent channel-sync activity across every unit (reference: the channels
 * page's "سجل المزامنة" card). Reads the same `channelLinks` the booking
 * cards' sync toggle/button write to, so this is a live log, not mock rows.
 */
function SyncLogSection() {
  const { units } = useAppStore();
  const fmt = useFormat();

  const entries = useMemo(() => {
    type Row = { key: string; platform: BookingSource; message: string; at?: string; ok: boolean };
    const rows: Row[] = [];
    units.forEach((u) => {
      (u.channelLinks ?? []).forEach((l) => {
        if (!l.lastSyncedAt && !l.lastSyncMessage) return;
        rows.push({
          key: `${u.id}-${l.id}`,
          platform: l.platform as unknown as BookingSource,
          message: l.lastSyncMessage || 'تمت المزامنة',
          at: l.lastSyncedAt,
          ok: l.lastSyncStatus !== 'error',
        });
      });
    });
    return rows.sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 6);
  }, [units]);

  return (
    <SectionCard title="سجل المزامنة" description="آخر العمليات بين VIORA ومنصات الحجوزات">
      {entries.length === 0 ? (
        <p className={`text-center py-6 ${emptyStateCls}`}>لا توجد عمليات مزامنة بعد</p>
      ) : (
        <div className="space-y-3">
          {entries.map((row) => {
            const brand = SOURCE_BRAND[row.platform];
            return (
              <div
                key={row.key}
                className="flex items-center justify-between gap-3 rounded-lg border border-viora-line bg-card/60 p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`rounded-full p-1.5 ${row.ok ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}
                  >
                    {row.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-foreground truncate">
                      {bookingSourceConfig[row.platform]?.label ?? brand.initial}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">{row.message}</div>
                  </div>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {row.at ? fmt.relative(row.at) : '—'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

/**
 * One booking rendered as a square platform card (reference: the channels
 * grid). The card leads with the channel the stay came from — brand square,
 * platform name, its commission and blurb — then the listing/stay facts, then
 * the same auto-sync switch + "مزامنة الآن" footer as the channels page.
 *
 * Both footer controls act on the real channel link of this booking's unit for
 * that platform, so the switch is genuine wiring and not decoration. Sources
 * with no integration (يدوي، المطار) show why instead.
 */
function BookingCard({
  booking,
  canManage,
  onOpen,
  onEdit,
  onDelete,
}: {
  booking: Booking;
  canManage: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const fmt = useFormat();

  const brand = SOURCE_BRAND[booking.source];
  const nights = booking.nightsCount || computeNights(booking.checkIn, booking.checkOut);
  const commissionPct = booking.totalAmount > 0
    ? Math.round((booking.commission / booking.totalAmount) * 100)
    : 0;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
      className="dashboard-card group relative flex flex-col overflow-hidden cursor-pointer transition-all hover:shadow-lg"
    >
      <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-l from-transparent via-viora-gold to-transparent opacity-60" />

      {/* Header — the platform the booking came from + its commission */}
      <div className="flex items-start justify-between gap-2 p-5 pb-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-bold text-white shadow-sm"
            style={{ backgroundColor: brand.color }}
          >
            {brand.initial}
          </div>
          <div className="min-w-0">
            <h3 className={`${cardTitleCls} text-foreground truncate`}>
              {bookingSourceConfig[booking.source].label}
            </h3>
            <p className="text-xs text-muted-foreground">
              عمولة {fmt.money(booking.commission)}
              {commissionPct > 0 && <span className="opacity-70"> · {fmt.number(commissionPct)}٪</span>}
            </p>
          </div>
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded-full ${badgeCls} ${statusLabels[booking.status].color}`}>
          {statusLabels[booking.status].label}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5">
        {/* Platform blurb (reference: the channel description line) */}
        <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2">{brand.description}</p>

        {/* 3-stat box (reference: إعلان / حجز/شهر / آخر مزامنة) — the unit,
            the exact dates, guest identity and money all live in the details
            popup only, so the card stays a quick channel/stay glance. */}
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-viora-line bg-viora-ivory/40 p-3 text-center">
          <div>
            <div className="text-lg font-bold text-foreground">{fmt.number(nights)}</div>
            <div className="text-xs text-muted-foreground">ليلة</div>
          </div>
          <div className="border-x border-viora-line">
            <div className="text-lg font-bold text-foreground">{fmt.number(booking.guestsCount || 1)}</div>
            <div className="text-xs text-muted-foreground">ضيف</div>
          </div>
          <div>
            <div className="text-xs font-semibold text-foreground">{fmt.relative(booking.createdAt)}</div>
            <div className="text-xs text-muted-foreground">تم الحجز</div>
          </div>
        </div>

        {/* Footer — where this stay came from, plus the row's own actions.
            Read-only on purpose: connecting a property to a platform is a
            property-level request handled on the property card (see
            components/channels/PropertySyncAction.tsx), not something to
            toggle from one booking. The switch that used to sit here wrote to
            client-only store state and persisted nothing. */}
        <div className="mt-auto border-t border-viora-line pt-4 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 min-w-0 text-xs text-muted-foreground">
            <Link2 size={12} className="shrink-0" />
            {/* The platform label alone, not "عبر <name>" — an interpolated
                sentence can't be matched by the AR→EN dictionary, whose keys
                are whole rendered strings. */}
            <span className="truncate">
              {brand.platform ? bookingSourceConfig[booking.source].label : 'حجز مباشر'}
            </span>
          </span>
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {canManage && (
              <button
                onClick={onEdit}
                className="p-1.5 rounded-lg text-muted-foreground hover:bg-viora-ivory hover:text-foreground transition-colors"
                title="تعديل الحجز"
              >
                <Pencil size={15} />
              </button>
            )}
            {canManage && (
              <button
                onClick={onDelete}
                className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                title="حذف الحجز"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Click-through hint */}
        <span className="flex items-center justify-end gap-1 text-xs text-viora-gold opacity-60 transition-all group-hover:opacity-100 group-hover:-translate-x-0.5">
          عرض كل التفاصيل والمدفوعات
          <ArrowUpLeft size={13} />
        </span>
      </div>
    </div>
  );
}

// Full booking details, opened when a card (or a stay in the grid) is clicked.
// Shows guest info, the stay, the source channel and its sync state, a live
// payment summary, and the payment-link actions.
function BookingDetailsModal({
  booking,
  onClose,
  onEdit,
}: {
  booking: Booking;
  onClose: () => void;
  onEdit?: (booking: Booking) => void;
}) {
  const { units, properties } = useAppStore();
  const fmt = useFormat();
  const unit = units.find((u) => u.id === booking.unitId);
  const property = unit ? properties.find((p) => p.id === unit.propertyId) : null;
  const brand = SOURCE_BRAND[booking.source];
  const link = brand.platform
    ? unit?.channelLinks?.find((l) => l.platform === brand.platform)
    : undefined;

  const nights = booking.nightsCount || computeNights(booking.checkIn, booking.checkOut);
  const commissionPct = booking.totalAmount > 0
    ? Math.round((booking.commission / booking.totalAmount) * 100)
    : 0;
  const timeline = timelineOf(booking);

  // Modals only mount on user interaction, so document always exists here;
  // the guard keeps any future SSR render from crashing.
  if (typeof document === 'undefined') return null;

  return createPortal(
    // Portaled to <body>: the page's `animate-fade-in` wrapper creates its own
    // stacking context that traps a nested fixed overlay UNDER the mobile nav
    // toggle (z-[60]) no matter how high its z-index is (see CreateModalShell
    // for the same fix). From <body>, z-[100] genuinely sits above the toggle.
    <div className="fixed inset-0 bg-[#2B2B2B]/40 z-[100] flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden rounded-3xl bg-[var(--viora-card)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: avatar + name + badges + actions, all on one line */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 px-6 pt-6">
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[#F3EADF] text-xl font-semibold text-[#C49A6C]">
            {booking.guestName.charAt(0)}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="truncate text-2xl font-bold text-[#2B2B2B]">{booking.guestName}</h2>
              <span className={`lux-badge ${statusLabels[booking.status].color}`}>
                {statusLabels[booking.status].label}
              </span>
              <span className="lux-badge lux-badge-gray">{timelineLabels[timeline]}</span>
              <span
                className="px-2.5 py-1 rounded-full text-xs font-semibold"
                style={{ backgroundColor: `${brand.color}1A`, color: brand.color }}
              >
                {bookingSourceConfig[booking.source].label}
              </span>
            </div>
            <p className="mt-1.5 truncate text-xs text-[#9A9A9A]">#{booking.id}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0 -me-2 -mt-2">
            {onEdit && (
              <button
                onClick={() => onEdit(booking)}
                className="grid place-items-center w-9 h-9 rounded-full text-[#9A9A9A] hover:bg-[#F3EADF] hover:text-[#2B2B2B] transition-colors"
                aria-label="تعديل الحجز"
                title="تعديل الحجز"
              >
                <Pencil size={16} />
              </button>
            )}
            <button
              onClick={onClose}
              className="grid place-items-center w-9 h-9 rounded-full text-[#9A9A9A] hover:bg-[#F3EADF] hover:text-[#2B2B2B] transition-colors"
              aria-label="إغلاق"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Stay: check-in / nights / check-out */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-3 rounded-2xl bg-[#FAF7F2] py-4 text-center">
            <div>
              <p className="text-sm text-[#9A9A9A]">الدخول</p>
              <p className="mt-1 text-lg font-bold text-[#2B2B2B] tabular-nums">
                {fmt.dateShort(booking.checkIn)}
              </p>
            </div>
            <div className="border-x border-[#E9E2D8]">
              <p className="text-sm text-[#9A9A9A]">الليالي</p>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-lg font-bold text-[#2B2B2B]">
                <Moon size={16} className="text-[#C49A6C]" />
                {fmt.number(nights)}
              </p>
            </div>
            <div>
              <p className="text-sm text-[#9A9A9A]">الخروج</p>
              <p className="mt-1 text-lg font-bold text-[#2B2B2B] tabular-nums">
                {fmt.dateShort(booking.checkOut)}
              </p>
            </div>
          </div>
        </div>

        {/* Details: two-column grid of icon + label/value */}
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 px-6 pt-6 pb-6 sm:grid-cols-2">
          <DetailRow
            icon={MapPin}
            label="العقار"
            value={property ? `${property.nameAr} · وحدة ${unit?.unitNumber ?? '—'}` : '—'}
          />
          <DetailRow icon={Users} label="الضيوف" value={`${fmt.number(booking.guestsCount || 1)} ضيف`} />
          <DetailRow icon={Phone} label="الجوال" value={booking.guestPhone || '—'} />
          <DetailRow icon={Mail} label="البريد" value={booking.guestEmail || '—'} />
          {booking.smartLockCode && (
            <DetailRow icon={KeyRound} label="رمز القفل" value={booking.smartLockCode} />
          )}
          {brand.platform && (
            <DetailRow
              icon={RefreshCw}
              label="حالة القناة"
              value={link ? (link.enabled ? 'مزامنة تلقائية' : 'موقوفة') : 'غير مرتبطة'}
            />
          )}
          {booking.commission > 0 && (
            <DetailRow
              icon={Percent}
              label="العمولة"
              value={`${fmt.money(booking.commission)} (${fmt.number(commissionPct)}٪)`}
            />
          )}
          <DetailRow
            icon={CalendarClock}
            label="تم الحجز"
            value={`${fmt.dateShort(booking.createdAt)} (${fmt.relative(booking.createdAt)})`}
          />
          {booking.cancelledAt && (
            <DetailRow icon={AlertTriangle} label="تاريخ الإلغاء" value={fmt.dateShort(booking.cancelledAt)} tone="danger" />
          )}
          {booking.cancelReason && (
            <NoteRow icon={AlertTriangle} label="سبب الإلغاء" value={booking.cancelReason} tone="danger" />
          )}
          {booking.notes && <NoteRow icon={StickyNote} label="ملاحظات" value={booking.notes} />}
        </div>

        <PaymentSection booking={booking} />
      </div>
    </div>,
    document.body,
  );
}

/** One label/value line in the details card — icon, short label, short value. */
function DetailRow({
  icon: Icon,
  label,
  value,
  tone = 'default',
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  tone?: 'default' | 'danger';
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#FAF3EA] text-[#C49A6C]">
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-[#9A9A9A]">{label}</p>
        <p
          className={`truncate text-base font-semibold leading-snug tabular-nums ${
            tone === 'danger' ? 'text-red-600' : 'text-[#2B2B2B]'
          }`}
          title={value}
        >
          {/* Phones/emails/codes stay LTR internally but sit on the same edge
              as their label, so the column reads as one block. */}
          <bdi>{value}</bdi>
        </p>
      </div>
    </div>
  );
}

/** Same row rhythm as DetailRow, for free-text values (notes, cancel reason)
 * that need to wrap onto their own line rather than squeeze into a column. */
function NoteRow({
  icon: Icon,
  label,
  value,
  tone = 'default',
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  tone?: 'default' | 'danger';
}) {
  return (
    <div className="flex items-start gap-3 sm:col-span-2">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${tone === 'danger' ? 'bg-red-50 text-red-500' : 'bg-[#FAF3EA] text-[#C49A6C]'}`}>
        <Icon size={18} />
      </span>
      <div className="min-w-0">
        <p className="text-sm text-[#9A9A9A]">{label}</p>
        <p className={`mt-0.5 line-clamp-2 break-words text-sm font-medium ${tone === 'danger' ? 'text-red-600' : 'text-[#2B2B2B]'}`}>
          {value}
        </p>
      </div>
    </div>
  );
}

// Payment section per booking (client decision 2026-08-21): ONE payment link
// per booking, created from this card and emailed to the guest. Styled as the
// card's footer band (matches the "clean booking card" design reference) — a
// single highlighted amount + one primary action, not a table. The full
// per-payment log/history no longer lives on the card: it moved to Settings →
// سجلات الدفع. The section is still a small state machine over the booking's
// payments:
//   • fully paid              → "تم الدفع" + settlement date/method
//   • a live link (initiated) → copy / open, refresh / confirm-received
//   • no live link, balance due → "إنشاء وإرسال رابط الدفع" — preceded by a
//     notice when the previous link was cancelled/expired/failed
//   • cancelled booking       → no create button at all
// Direct bookings get their link minted automatically on creation, so most of
// the time an operator opens this card the link is already here.
const BOOKING_CURRENCY_LABEL: Record<string, string> = { SAR: 'ريال', USD: 'دولار' };

const PAYMENT_STATUS_CONFIG: Record<Payment['status'], { label: string; color: string }> = {
  initiated: { label: 'بانتظار الدفع', color: 'lux-badge-gold' },
  paid: { label: 'مدفوع', color: 'lux-badge-green' },
  failed: { label: 'فشل', color: 'lux-badge-red' },
  refunded: { label: 'مُسترجع', color: 'lux-badge-gray' },
  canceled: { label: 'ملغي', color: 'lux-badge-gray' },
  expired: { label: 'منتهي', color: 'lux-badge-gray' },
  voided: { label: 'لاغٍ', color: 'lux-badge-gray' },
};

/** Statuses that mean "the previous link is dead — a new one may be created". */
const DEAD_LINK_STATUSES: Payment['status'][] = ['canceled', 'expired', 'voided', 'failed'];

function PaymentSection({ booking }: { booking: Booking }) {
  const { payments, paymentProviderLive, createPayment, refreshPayment, simulatePayment } = useAppStore();
  const fmt = useFormat();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // Set right after a successful create in THIS session so the card can say
  // where the link went (email / nowhere) next to the copy/open buttons.
  const [justSent, setJustSent] = useState<string[] | null>(null);

  const bookingPayments = useMemo(
    () =>
      payments
        .filter((p) => p.bookingId === booking.id)
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [payments, booking.id],
  );

  const currency = bookingPayments[0]?.currency || 'SAR';
  const summary = useMemo(
    () =>
      summarizeBookingPayments(
        booking.totalAmount,
        bookingPayments.map((p) => ({ amount: p.amount, status: p.status })),
      ),
    [booking.totalAmount, bookingPayments],
  );

  const money = (minor: number) =>
    `${fmt.number(minor / 100, { minimumFractionDigits: 2 })} ${BOOKING_CURRENCY_LABEL[currency] ?? currency}`;

  const activeLink = bookingPayments.find((p) => p.status === 'initiated');
  const latest = bookingPayments[0];
  const isCancelledBooking = booking.status === 'cancelled';
  const fullyPaid = booking.totalAmount > 0 && summary.remainingMinor === 0 && summary.paidMinor > 0;
  const lastPaid = bookingPayments.find((p) => p.status === 'paid');
  const balanceDue = booking.totalAmount > 0 && summary.remainingMinor > 0;
  const canCreate = balanceDue && !activeLink && !isCancelledBooking;
  // The previous link died (cancelled / expired / failed) and nothing has
  // replaced it yet — tell the operator a fresh one can be created.
  const previousDied = !activeLink && !!latest && DEAD_LINK_STATUSES.includes(latest.status);

  async function handleCreate() {
    setBusy(true);
    setLinkError(null);
    setJustSent(null);
    try {
      const created = await createPayment({ bookingId: booking.id });
      if (!created) {
        const detail = useAppStore.getState().lastPaymentError;
        // A 409 means the link already exists (auto-minted, or from another
        // device) — the store re-fetches it, so the buttons appear on their
        // own; no error to show.
        if (detail?.startsWith('active_link_exists')) return;
        setLinkError(detail ? `تعذّر إنشاء رابط الدفع: ${detail}` : 'تعذّر إنشاء رابط الدفع. حاول مرة أخرى.');
        return;
      }
      const sent = (created as Payment & { sentChannels?: string[] }).sentChannels ?? [];
      setJustSent(sent);
      toast.success(sent.length > 0 ? 'تم إنشاء رابط الدفع وإرساله للضيف عبر البريد' : 'تم إنشاء رابط الدفع');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh(id: string) {
    setRefreshing(true);
    try {
      await refreshPayment(id);
    } finally {
      setRefreshing(false);
    }
  }

  function copyLink(p: Payment) {
    if (!p.url) return;
    navigator.clipboard?.writeText(p.url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  if (booking.totalAmount <= 0) return null;

  const primaryLabel = fullyPaid ? 'المبلغ المدفوع' : balanceDue ? 'المبلغ المطلوب' : 'المبلغ';
  const primaryMinor = fullyPaid ? summary.paidMinor : balanceDue ? summary.remainingMinor : summary.totalMinor;

  return (
    <div
      className="border-t border-[#F0EBE3] bg-[#FAF7F2] px-6 py-5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {/* Primary amount */}
        <div className="min-w-0 flex-1">
          <p className="text-sm text-[#9A9A9A]">{primaryLabel}</p>
          <p className="mt-0.5 text-3xl font-bold tabular-nums text-[#2B2B2B]">
            {fmt.number(primaryMinor / 100, { minimumFractionDigits: 2 })}
            <span className="ms-1.5 text-base font-normal text-[#9A9A9A]">
              {BOOKING_CURRENCY_LABEL[currency] ?? currency}
            </span>
          </p>
          {fullyPaid && (
            <span className="lux-badge lux-badge-green mt-1 inline-flex items-center gap-1">
              <CheckCircle2 size={12} /> تم الدفع
            </span>
          )}
          {/* Totals — only when it adds information beyond the primary amount */}
          {!fullyPaid && summary.paidMinor > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9A9A9A]">
              <span>
                الإجمالي: <span className="font-semibold text-[#2B2B2B]">{money(summary.totalMinor)}</span>
              </span>
              <span>
                المدفوع: <span className="font-semibold text-emerald-600">{money(summary.paidMinor)}</span>
              </span>
            </div>
          )}
        </div>

        {/* Primary action sits beside the amount instead of below it */}
        {canCreate && (
          <button
            onClick={handleCreate}
            disabled={busy}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#C49A6C] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
            إنشاء وإرسال رابط الدفع
          </button>
        )}
        {activeLink?.url && (
          <div className="flex shrink-0 items-center gap-5">
            <a
              href={activeLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6B6B6B] transition-colors hover:text-[#2B2B2B]"
            >
              <ExternalLink size={16} /> فتح
            </a>
            <button
              onClick={() => copyLink(activeLink)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C49A6C] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
            >
              <Copy size={16} /> {copied ? 'تم النسخ ✓' : 'نسخ رابط الدفع'}
            </button>
          </div>
        )}
      </div>

      {summary.overpaidMinor > 0 && (
        <p className="mt-2 text-xs font-semibold text-red-600">
          مدفوع بزيادة {money(summary.overpaidMinor)} عن إجمالي الحجز الحالي
        </p>
      )}

      {/* State: fully paid */}
      {fullyPaid && lastPaid && (lastPaid.paidAt || lastPaid.method) && (
        <p className="mt-2 flex flex-wrap items-center gap-1 text-xs text-emerald-700">
          {lastPaid.paidAt && (
            <>
              <span>سُدّد بتاريخ</span>
              <span>{fmt.dateShort(lastPaid.paidAt)}</span>
            </>
          )}
          {lastPaid.method && <span>· {lastPaid.method}</span>}
        </p>
      )}

      {/* Secondary controls for a live link — refresh / confirm-received (test mode) */}
      {activeLink && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            {!paymentProviderLive && <span className="lux-badge lux-badge-gold">وضع تجريبي</span>}
            <button
              onClick={() => handleRefresh(activeLink.id)}
              disabled={refreshing}
              className="flex items-center gap-1 text-xs text-[#9A9A9A] hover:text-[#2B2B2B] disabled:opacity-50"
            >
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} /> تحديث الحالة
            </button>
            {/* In test/simulation mode: a clear "mark as paid" action. */}
            {!paymentProviderLive && (
              <button
                onClick={() => simulatePayment(activeLink.id)}
                className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                <Wallet size={13} /> تأكيد استلام الدفعة
              </button>
            )}
          </div>
          {(justSent !== null || !booking.guestEmail) && (
            <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs leading-relaxed text-[#9A9A9A]">
              <Mail size={11} />
              <span>
                {justSent
                  ? justSent.length > 0
                    ? 'أُرسل الرابط للضيف عبر البريد الإلكتروني.'
                    : 'لم يُرسل تلقائياً — لا يوجد بريد إلكتروني للضيف. انسخ الرابط وأرسله يدوياً.'
                  : 'لا يوجد بريد إلكتروني للضيف — انسخ الرابط وأرسله يدوياً.'}
              </span>
            </p>
          )}
        </>
      )}

      {/* Notice: the previous link died */}
      {previousDied && !isCancelledBooking && balanceDue && latest && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2.5">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
          <p className="flex flex-wrap items-center gap-1.5 text-xs leading-relaxed text-amber-800">
            <span>أُلغي رابط الدفع السابق — يمكنك إنشاء رابط جديد وإرساله للضيف.</span>
            <span className={`lux-badge ${PAYMENT_STATUS_CONFIG[latest.status].color}`}>
              {PAYMENT_STATUS_CONFIG[latest.status].label}
            </span>
          </p>
        </div>
      )}
      {isCancelledBooking && bookingPayments.length > 0 && !fullyPaid && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-gray-200 bg-gray-100 px-3 py-2.5">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-gray-500" />
          <p className="text-xs leading-relaxed text-gray-600">أُلغي رابط الدفع مع إلغاء الحجز.</p>
        </div>
      )}

      {/* State: no live link, balance due → create + send */}
      {canCreate && linkError && <p className="mt-2 text-xs leading-relaxed text-red-600">{linkError}</p>}
    </div>
  );
}

function AddBookingModal({
  onClose,
  prefill,
  editBooking,
}: {
  onClose: () => void;
  prefill?: { unitId: string; checkIn: string } | null;
  /** When provided, the modal edits this existing booking instead of creating one. */
  editBooking?: Booking | null;
}) {
  const { units, properties, addBookingSafe, updateBooking, checkConflict } = useAppStore();
  const fmt = useFormat();
  const isEdit = !!editBooking;

  // Default check-out = day after the clicked day.
  const defaultCheckout = (checkIn: string) => {
    if (!checkIn) return '';
    const t = toDay(checkIn) + 86400000;
    return new Date(t).toISOString().slice(0, 10);
  };

  const [form, setForm] = useState({
    guestName: editBooking?.guestName ?? '',
    guestPhone: editBooking?.guestPhone ?? '',
    guestEmail: editBooking?.guestEmail ?? '',
    unitId: editBooking?.unitId ?? prefill?.unitId ?? '',
    source: (editBooking?.source ?? 'manual') as BookingSource,
    status: (editBooking?.status ?? 'confirmed') as BookingStatus,
    checkIn: editBooking?.checkIn ?? prefill?.checkIn ?? '',
    checkOut: editBooking?.checkOut ?? (prefill?.checkIn ? defaultCheckout(prefill.checkIn) : ''),
    totalAmount: editBooking?.totalAmount ?? 0,
    guestsCount: editBooking?.guestsCount ?? 1,
    notes: editBooking?.notes ?? '',
  });
  const [submitError, setSubmitError] = useState('');
  // Track whether the operator manually overrode the price. Once they type a
  // custom total we stop auto-recalculating it from the nightly rate so we
  // never clobber a negotiated amount; changing dates still updates the nights.
  const [priceEdited, setPriceEdited] = useState(false);

  // The email is optional, but when present it must be well-formed: it is the
  // address the payment link and the booking-confirmation email go to.
  const emailValid = useMemo(() => {
    const v = form.guestEmail.trim();
    return v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }, [form.guestEmail]);

  // Allow booking any unit except ones under maintenance; conflicts are
  // handled by the date engine, not by the unit's current snapshot status.
  const bookableUnits = units.filter(u => u.status !== 'maintenance');
  const unitOptions = useMemo(
    () => buildUnitOptions(bookableUnits, properties, { withPrice: true }),
    [bookableUnits, properties],
  );

  // Live-derived duration (nights) — always tracks the current dates.
  const nights = useMemo(
    () => computeNights(form.checkIn, form.checkOut),
    [form.checkIn, form.checkOut],
  );
  const nightlyRate = useMemo(
    () => units.find(u => u.id === form.unitId)?.pricePerNight ?? 0,
    [units, form.unitId],
  );

  // Auto-recalculate the total price whenever the stay length or the unit
  // changes, UNLESS the operator has manually edited the amount. This directly
  // satisfies: "updating the Check-out Date automatically triggers a
  // re-calculation of the total price and duration (nights)".
  useEffect(() => {
    if (priceEdited) return;
    if (nights > 0 && nightlyRate > 0) {
      const recalculated = nights * nightlyRate;
      setForm((f) => (f.totalAmount === recalculated ? f : { ...f, totalAmount: recalculated }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nights, nightlyRate, priceEdited]);

  // Live conflict / validation preview (recomputed on every relevant change).
  // When editing, ignore the booking's own dates so it doesn't conflict with itself.
  const liveConflict = useMemo(() => {
    if (!form.unitId || !form.checkIn || !form.checkOut) return null;
    const dateError = validateDates(form.checkIn, form.checkOut);
    if (dateError) return { hasConflict: true, conflicts: [], reason: dateError };
    return checkConflict(form.unitId, form.checkIn, form.checkOut, editBooking?.id);
  }, [form.unitId, form.checkIn, form.checkOut, checkConflict, editBooking?.id]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!form.unitId) {
      setSubmitError('اختر الوحدة');
      return;
    }
    if (!emailValid) {
      setSubmitError('البريد الإلكتروني غير صالح');
      return;
    }
    const unit = units.find(u => u.id === form.unitId);
    const property = unit ? properties.find(p => p.id === unit.propertyId) : null;

    if (isEdit && editBooking) {
      // Editing: re-validate dates against other bookings (excluding this one).
      const conflict = checkConflict(form.unitId, form.checkIn, form.checkOut, editBooking.id);
      if (conflict.hasConflict) {
        setSubmitError(conflict.reason || 'لا يمكن حفظ التعديل: تعارض في التواريخ');
        return;
      }
      updateBooking(editBooking.id, {
        unitId: form.unitId,
        propertyId: property?.id || editBooking.propertyId,
        ownerId: property?.ownerId || editBooking.ownerId,
        operatorId: property?.operatorId || editBooking.operatorId,
        guestName: form.guestName,
        guestPhone: form.guestPhone,
        guestEmail: form.guestEmail.trim(),
        source: form.source,
        status: form.status,
        checkIn: form.checkIn,
        checkOut: form.checkOut,
        totalAmount: form.totalAmount,
        commission: Math.round(form.totalAmount * 0.15),
        nightsCount: nights,
        guestsCount: form.guestsCount,
        notes: form.notes,
      }).then((saved) => {
        // One-time nudge: the new total dropped below what was already paid.
        // The persistent version of this signal is the "مدفوع بزيادة" badge
        // rendered from summarizeBookingPayments wherever paid/remaining shows.
        if (saved && saved.paymentWarning) {
          toast.info('المدفوع يتجاوز إجمالي الحجز الجديد بمقدار:', {
            value: fmt.money(saved.paymentWarning.overpaidMinor / 100),
          });
        }
        // Backstop for the inline hint above: if the admin saved a date/unit
        // change without noticing the unit has no nightly rate, the server
        // left totalAmount untouched — make sure that isn't silent.
        if (saved && saved.priceRecalcWarning) {
          toast.info('أدخل السعر يدوياً — الوحدة بلا سعر لليلة محدد');
        }
      });
      onClose();
      return;
    }

    const newBooking: Booking = {
      id: `b${Date.now()}`,
      unitId: form.unitId,
      propertyId: property?.id || '',
      ownerId: property?.ownerId || '',
      operatorId: property?.operatorId || '',
      guestName: form.guestName,
      guestPhone: form.guestPhone,
      guestEmail: form.guestEmail.trim(),
      source: form.source,
      status: 'confirmed',
      checkIn: form.checkIn,
      checkOut: form.checkOut,
      totalAmount: form.totalAmount,
      commission: Math.round(form.totalAmount * 0.15),
      nightsCount: nights,
      guestsCount: form.guestsCount,
      notes: form.notes,
      // smartLockCode is auto-generated server-side: if the unit has a smart
      // lock, the booking API mints a real guest PIN and provisions it. Leaving
      // it undefined here lets the server own that flow.
      createdAt: new Date().toISOString().split('T')[0],
    };

    // The store performs the authoritative conflict check and only adds when free.
    const result = addBookingSafe(newBooking);
    if (result.hasConflict) {
      setSubmitError(result.reason || 'لا يمكن إنشاء الحجز: تعارض في التواريخ');
      return;
    }
    onClose();
  };

  const blocked = !!liveConflict?.hasConflict;
  const selectedUnitLabel = unitOptions.find(o => o.value === form.unitId)?.label;

  return (
    <CreateModalShell
      icon={<CalendarRange size={19} />}
      title={isEdit ? 'تعديل بيانات الحجز' : 'إضافة حجز جديد'}
      subtitle={isEdit ? 'حدّث تفاصيل الحجز وتحقق من التوفر' : 'سجّل حجزاً جديداً وتحقق من التوفر'}
      onClose={onClose}
      onSubmit={handleSubmit}
      actions={
        <PrimaryAction disabled={blocked || !emailValid}>
          <Check size={18} />
          <span>{isEdit ? 'حفظ التعديلات' : 'تأكيد الحجز'}</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-[#F3E9DC] px-2.5 py-0.5 text-xs font-semibold text-[#A87F50]">حجز</span>
            <span className="text-xs font-semibold text-[#9A9A9A]">
              {bookingSourceConfig[form.source]?.label} · {isEdit ? 'تعديل' : 'حجز جديد'}
            </span>
          </div>
          <div className={`mt-3 truncate ${cardTitleCls} text-[#2B2B2B]`}>{form.guestName.trim() || 'اسم الضيف'}</div>
          <div className="mt-0.5 truncate text-sm text-[#6E6E6E]">{form.guestPhone.trim() || 'رقم الجوال'}</div>
          <div dir="ltr" className="truncate text-right text-sm text-[#6E6E6E]">
            {form.guestEmail.trim() || 'guest@example.com'}
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Building2 size={14} className="text-[#C49A6C]" /> الوحدة</span>
              <span className="truncate font-medium text-[#2B2B2B]">{selectedUnitLabel || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><CalendarRange size={14} className="text-[#C49A6C]" /> الفترة</span>
              <span className="truncate font-medium text-[#2B2B2B]">
                {form.checkIn || form.checkOut
                  ? `${form.checkIn ? fmt.date(form.checkIn) : '—'} ← ${form.checkOut ? fmt.date(form.checkOut) : '—'}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Moon size={14} className="text-[#C49A6C]" /> الليالي</span>
              <span className="font-medium text-[#2B2B2B]">{nights > 0 ? `${fmt.number(nights)} ليلة` : '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Users size={14} className="text-[#C49A6C]" /> الضيوف</span>
              <span className="font-medium text-[#2B2B2B]">{fmt.number(form.guestsCount)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Mail size={14} className="text-[#C49A6C]" /> التأكيد</span>
              <span className="font-medium text-[#2B2B2B]">{form.guestEmail.trim() ? 'بريد إلكتروني' : '—'}</span>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F0EBE3] pt-3">
            <span className="text-sm text-[#6E6E6E]">الإجمالي</span>
            <span className="text-lg font-bold text-[#A87F50]">{fmt.number(form.totalAmount || 0)} <span className="text-xs font-medium text-[#6E6E6E]">ر.س</span></span>
          </div>
          {liveConflict && (
            <div className={`mt-3 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${liveConflict.hasConflict ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
              {liveConflict.hasConflict ? 'تعارض في التواريخ' : 'الوحدة متاحة في هذه الفترة'}
            </div>
          )}
        </PreviewCard>
      }
    >
          <FormSection n={1} title="بيانات الضيف">
          {/* Stacks on phones — a half-width cell is too tight for the
              country-code + number composite field to breathe. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>اسم الضيف</label>
              <input
                type="text"
                required
                value={form.guestName}
                onChange={e => setForm({...form, guestName: e.target.value})}
                placeholder="مثال: خالد العامري"
                className="lux-input w-full"
              />
            </div>
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>رقم الجوال</label>
              <PhoneInput
                required
                value={form.guestPhone}
                onChange={(guestPhone) => setForm({ ...form, guestPhone })}
              />
            </div>
            <div className="col-span-full">
              <label className={`flex items-center gap-1.5 ${labelCls} text-[#2B2B2B] mb-1`}>
                <Mail size={14} className="text-[#C49A6C]" />
                البريد الإلكتروني
              </label>
              <input
                type="email"
                dir="ltr"
                value={form.guestEmail}
                onChange={e => setForm({...form, guestEmail: e.target.value})}
                placeholder="guest@example.com"
                className={`lux-input w-full text-left ${emailValid ? '' : '!border-red-400 focus:!border-red-400'}`}
              />
              <p className={`mt-1 text-xs ${emailValid ? 'text-[#9A9A9A]' : 'text-red-600'}`}>
                {emailValid
                  ? 'يُستخدم لإرسال رابط الدفع وتأكيد الحجز للضيف'
                  : 'البريد الإلكتروني غير صالح'}
              </p>
            </div>
          </div>
          </FormSection>

          <FormSection n={2} title="الوحدة والمصدر">
          <div>
            <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>الوحدة</label>
            <SearchableSelect
              options={unitOptions}
              value={form.unitId}
              onChange={(v) => setForm({ ...form, unitId: v })}
              placeholder="اختر الوحدة"
              searchPlaceholder="ابحث برقم الوحدة أو اسم العقار…"
              emptyText="لا توجد وحدات مطابقة"
            />
          </div>
          <div>
            <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>مصدر الحجز</label>
            <select
              value={form.source}
              onChange={e => setForm({...form, source: e.target.value as BookingSource})}
              className="lux-input w-full"
            >
              <option value="manual">يدوي</option>
              <option value="airbnb">Airbnb</option>
              <option value="booking_com">Booking.com</option>
              <option value="agoda">Agoda</option>
              <option value="expedia">Expedia</option>
              <option value="almatar">المطار</option>
            </select>
          </div>
          {isEdit && (
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>حالة الحجز</label>
              <select
                value={form.status}
                onChange={e => setForm({ ...form, status: e.target.value as BookingStatus })}
                className="lux-input w-full"
              >
                <option value="confirmed">مؤكد</option>
                <option value="checked_in">وصل (تسجيل دخول)</option>
                <option value="checked_out">غادر (تسجيل خروج)</option>
                <option value="cancelled">ملغي</option>
              </select>
            </div>
          )}
          </FormSection>

          <FormSection n={3} title="التواريخ والتسعير">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>تاريخ الدخول</label>
              <input
                type="date"
                required
                value={form.checkIn}
                onChange={e => setForm({...form, checkIn: e.target.value})}
                className="lux-input w-full"
              />
            </div>
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>تاريخ الخروج</label>
              <input
                type="date"
                required
                value={form.checkOut}
                onChange={e => setForm({...form, checkOut: e.target.value})}
                className="lux-input w-full"
              />
            </div>
          </div>
          {/* Duration + guests: nights is auto-derived from the dates. */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>عدد الليالي</label>
              <div className="lux-input w-full bg-[#FAF7F2] text-[#2B2B2B] flex items-center gap-2">
                <Moon size={15} className="text-[#C49A6C]" />
                <span>{nights > 0 ? `${nights} ليلة` : '—'}</span>
                <span className="text-xs text-[#9A9A9A]">(يُحتسب تلقائياً)</span>
              </div>
            </div>
            <div>
              <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>عدد الضيوف</label>
              <input
                type="number"
                min={1}
                required
                value={form.guestsCount || ''}
                onChange={e => setForm({ ...form, guestsCount: Math.max(1, Number(e.target.value) || 1) })}
                className="lux-input w-full"
              />
            </div>
          </div>
          <div>
            <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>المبلغ الإجمالي (ر.س)</label>
            <input
              type="number"
              required
              value={form.totalAmount || ''}
              onChange={e => { setPriceEdited(true); setForm({...form, totalAmount: Number(e.target.value)}); }}
              className="lux-input w-full"
            />
            {nightlyRate > 0 && nights > 0 && (
              <p className="text-xs text-[#9A9A9A] mt-1">
                {priceEdited
                  ? `السعر المقترح: ${fmt.money(nights * nightlyRate)} (${fmt.number(nights)} × ${fmt.number(nightlyRate)})`
                  : `محتسب تلقائياً: ${fmt.number(nights)} ليلة × ${fmt.money(nightlyRate)}`}
                {priceEdited && (
                  <button
                    type="button"
                    onClick={() => { setPriceEdited(false); setForm(f => ({ ...f, totalAmount: nights * nightlyRate })); }}
                    className="text-[#C49A6C] font-medium ms-2 hover:underline"
                  >
                    إعادة الاحتساب
                  </button>
                )}
              </p>
            )}
            {nightlyRate === 0 && nights > 0 && (
              <p className="text-xs text-amber-600 mt-1">
                أدخل السعر يدوياً — الوحدة بلا سعر لليلة محدد
              </p>
            )}
          </div>
          <div>
            <label className={`block ${labelCls} text-[#2B2B2B] mb-1`}>ملاحظات</label>
            <textarea
              value={form.notes}
              onChange={e => setForm({...form, notes: e.target.value})}
              rows={2}
              placeholder="طلبات خاصة، وقت الوصول، تفاصيل إضافية…"
              className="lux-input w-full"
            />
          </div>
          {/* Live availability feedback */}
          {liveConflict?.hasConflict && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">تعارض في التواريخ</p>
                <p className="text-xs mt-0.5">{liveConflict.reason}</p>
              </div>
            </div>
          )}
          {liveConflict && !liveConflict.hasConflict && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
              <Check size={18} className="shrink-0" />
              <span>الوحدة متاحة في هذه الفترة</span>
            </div>
          )}
          {submitError && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}
          </FormSection>
    </CreateModalShell>
  );
}

// Bookings contain guest contact details and revenue — restricted to
// managers and owners. Guards against direct-URL access by other roles.
export default function BookingsPage() {
  return (
    <RouteGuard>
      <Suspense fallback={null}>
        <BookingsPageContent />
      </Suspense>
    </RouteGuard>
  );
}
