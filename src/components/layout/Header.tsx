'use client';

import { Bell, Search, Building2, CalendarDays, Users as UsersIcon, X, CheckCheck } from 'lucide-react';
import { useAppStore } from '@/store';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import WorkerLanguageSwitcher from '@/components/i18n/WorkerLanguageSwitcher';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import { pickText } from '@/lib/i18n/dictionary';
import { useFormat } from '@/lib/time/useFormat';
import { canAccessRoute } from '@/lib/route-permissions';
import { phoneMatches } from '@/lib/phone';

type SearchResult = {
  id: string;
  label: string;
  sub: string;
  href: string;
  icon: React.ElementType;
};

// Returns false during SSR and the first client render, true afterwards — a
// lint-clean "are we mounted on the client?" signal (no setState in an effect).
const emptySubscribe = () => () => {};
function useIsMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export default function Header() {
  const { notifications, bookings, properties, units, users, currentUser, markAllNotificationsRead, markNotificationRead } = useAppStore();
  const router = useRouter();
  // Global search and notification deep-links both target module pages. Since
  // the owner workspace shrank to reports + financials (2026-08-20), a link to
  // /bookings or /properties would drop them on the "no permission" screen —
  // so anything they cannot open is filtered out rather than offered.
  const canOpen = useCallback(
    (href: string) => canAccessRoute(currentUser?.role, href, currentUser?.adminRole ?? null, currentUser?.moduleAccess),
    [currentUser?.role, currentUser?.adminRole, currentUser?.moduleAccess],
  );
  const [showNotifications, setShowNotifications] = useState(false);
  const [query, setQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const unreadCount = notifications.filter(n => !n.isRead).length;
  const { t, language } = usePreferences();
  const fmt = useFormat();

  // Render the current date only after mount. The locale-formatted date can
  // differ between server (SSR) and client (timezone / Intl data), so we keep
  // it client-only to avoid a hydration mismatch.
  const mounted = useIsMounted();
  // Formatted in the user's chosen language AND timezone (a late-evening
  // GMT+3 user must not see yesterday's date because the server is on UTC).
  const todayLabel = mounted ? fmt.dateFull(new Date()) : '';

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: SearchResult[] = [];

    bookings.forEach(b => {
      if (b.guestName.toLowerCase().includes(q) || phoneMatches(b.guestPhone, q)) {
        out.push({ id: b.id, label: b.guestName, sub: `حجز • ${b.checkIn} → ${b.checkOut}`, href: '/bookings', icon: CalendarDays });
      }
    });
    properties.forEach(p => {
      if (p.nameAr.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.city.includes(q)) {
        out.push({ id: p.id, label: p.nameAr, sub: `عقار • ${p.city}`, href: '/properties', icon: Building2 });
      }
    });
    units.forEach(u => {
      if (u.unitNumber.toLowerCase().includes(q)) {
        out.push({ id: u.id, label: `وحدة ${u.unitNumber}`, sub: 'وحدة سكنية', href: '/properties', icon: Building2 });
      }
    });
    users.forEach(u => {
      if (u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) {
        out.push({ id: u.id, label: u.name, sub: `مستخدم • ${u.email}`, href: '/users', icon: UsersIcon });
      }
    });
    return out.filter((r) => canOpen(r.href)).slice(0, 8);
  }, [query, bookings, properties, units, users, canOpen]);

  function go(href: string) {
    setQuery('');
    setShowResults(false);
    router.push(href);
  }

  return (
    <header className="sticky top-0 z-30 bg-viora-ivory/80 backdrop-blur-md border-b border-border px-4 sm:px-6 py-4">
      <div className="flex items-center justify-between gap-4">
        {/* Spacer for mobile (menu button is in Sidebar) */}
        <div className="lg:hidden w-10" />

        {/* Brand strapline — the reference's quiet end-hand caption */}
        <div className="hidden lg:flex flex-col">
          <span className="text-xs uppercase tracking-[0.3em] text-viora-gold">
            Better Operations · Better Stays
          </span>
          <span className="text-sm font-medium text-foreground/70">Smart Apartment Management</span>
        </div>

        {/* Search */}
        <div className="hidden md:flex items-center flex-1 max-w-md">
          <div className="relative w-full">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
            <input
              type="text"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
              onFocus={() => setShowResults(true)}
              placeholder={t('header.search')}
              className="h-10 w-full rounded-full border border-viora-line bg-card/60 ps-10 pe-9 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-viora-gold/40"
            />
            {query && (
              <button onClick={() => { setQuery(''); setShowResults(false); }} className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[#6E6E6E] hover:text-[#2B2B2B]">
                <X size={16} />
              </button>
            )}

            {showResults && query.trim() && (
              <div className="absolute start-0 top-full mt-2 w-full bg-white rounded-2xl shadow-[0_12px_32px_-12px_rgba(0,0,0,0.18)] border border-[var(--viora-border)] p-2 animate-slide-in max-h-80 overflow-y-auto">
                {results.length === 0 ? (
                  <p className="text-xs text-[#6E6E6E] text-center py-4">{t('header.noResults')}</p>
                ) : (
                  results.map(r => (
                    <button
                      key={`${r.href}-${r.id}`}
                      onClick={() => go(r.href)}
                      className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#FAF7F2] text-start transition-colors"
                    >
                      <div className="lux-icon-chip w-8 h-8 flex-shrink-0">
                        <r.icon size={15} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#2B2B2B] truncate">{r.label}</p>
                        <p className="text-xs text-[#6E6E6E] truncate">{r.sub}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3">
          {/* Language switcher — workers only (auto device-language override) */}
          <WorkerLanguageSwitcher />

          {/* Notifications */}
          <div className="relative">
            <button
              onClick={() => setShowNotifications(!showNotifications)}
              className="relative p-2.5 hover:bg-viora-gold-soft/40 rounded-full transition-colors"
            >
              <Bell size={20} className="text-foreground" />
              {unreadCount > 0 && (
                <span className="absolute top-1 end-1 w-4 h-4 bg-viora-gold text-viora-ivory text-xs font-bold rounded-full flex items-center justify-center ring-2 ring-viora-ivory">
                  {fmt.number(unreadCount)}
                </span>
              )}
            </button>

            {showNotifications && (
              <div className="absolute end-0 top-full mt-2 w-80 bg-white rounded-2xl shadow-[0_12px_32px_-12px_rgba(0,0,0,0.18)] border border-[var(--viora-border)] p-4 animate-slide-in">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-[#2B2B2B]">{t('header.notifications')}</h3>
                  {unreadCount > 0 && (
                    <button
                      onClick={() => markAllNotificationsRead()}
                      className="flex items-center gap-1 text-xs text-[#A87F50] hover:text-[#C49A6C] transition-colors"
                    >
                      <CheckCheck size={13} /> {t('header.markAllRead')}
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-[#6E6E6E] text-center py-4">{t('header.noNotifications')}</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {notifications.slice(0, 8).map(n => (
                      <button
                        key={n.id}
                        onClick={() => {
                          if (!n.isRead) markNotificationRead(n.id);
                          if (n.actionUrl && canOpen(n.actionUrl)) { setShowNotifications(false); router.push(n.actionUrl); }
                        }}
                        className={`w-full text-start p-3 rounded-xl text-sm transition-colors hover:bg-[#FAF7F2] ${n.isRead ? 'bg-[#FAF7F2]/60' : 'bg-[#F3EADF] border-s-2 border-[#C49A6C]'}`}
                      >
                        {/* Composed on the server with names and dates in
                            them, so the DOM translator can't touch these —
                            both sides are stored, and we pick one. */}
                        <p className="font-medium text-[#2B2B2B]">{pickText(n.title, n.titleAr, language)}</p>
                        <p className="text-[#6E6E6E] text-xs mt-1">{pickText(n.message, n.messageAr, language)}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Current date (client-only to avoid SSR hydration mismatch) */}
          <div className="hidden sm:block text-xs text-gray-500" suppressHydrationWarning>
            {todayLabel}
          </div>
        </div>
      </div>
    </header>
  );
}
