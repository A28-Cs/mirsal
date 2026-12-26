'use client';

import { useSyncExternalStore } from 'react';
import { useAppStore } from '@/store';
import OperatorOverview from '@/components/dashboard/OperatorOverview';
import OwnerHome from '@/components/dashboard/OwnerHome';
import AccountRevenueTable from '@/components/dashboard/AccountRevenueTable';
import {
  Building2,
  ArrowUpRight,
  Clock,
  Bell,
  Users,
  CreditCard,
  Globe,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import { summarizeBookingPayments } from '@/lib/payments/amounts';
import { useFormat } from '@/lib/time/useFormat';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import { pickText } from '@/lib/i18n/dictionary';
import { pageTitleCls, pageSubtitleCls } from '@/components/ui/typography';

// Returns false during SSR and the first client render, true afterwards.
const emptySubscribe = () => () => {};
function useIsMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function DashboardPageContent() {
  const { dashboardStats, bookings, payments, currentUser, notifications } = useAppStore();
  // The platform admin (system manager) sees aggregate SaaS metrics across all
  // tenants instead of a single company's operational KPIs.
  const isAdmin = currentUser?.role === 'admin';
  // The operating company gets a focused operational dashboard (assigned units,
  // active bookings, pending maintenance, unit status + a task-management board)
  // instead of the generic revenue-oriented view.
  const isOperator = currentUser?.role === 'operator';

  // The locale-formatted date differs between server and client (timezone /
  // Intl data), so the header badge stays empty until after mount.
  const fmt = useFormat();
  const mounted = useIsMounted();
  const todayLabel = mounted ? fmt.dateFull(new Date()) : '';

  const recentNotifications = notifications.slice(0, 4);

  // Admin sees the platform-wide overview — same 4-card + notifications +
  // quick-links layout as the reference dashboard, wired to real aggregate
  // data instead of a single company's operational KPIs.
  if (isAdmin) {
    const outstandingMinor = bookings.reduce((sum, b) => {
      const bookingPayments = payments
        .filter((p) => p.bookingId === b.id)
        .map((p) => ({ amount: p.amount, status: p.status }));
      return sum + summarizeBookingPayments(b.totalAmount, bookingPayments).remainingMinor;
    }, 0);

    const unreadNotifications = notifications.filter((n) => !n.isRead).length;

    const adminStatCards = [
      { title: 'إجمالي العقارات', value: fmt.number(dashboardStats.totalProperties), icon: Building2 },
      { title: 'المستأجرين النشطين', value: fmt.number(dashboardStats.activeBookings), icon: Users },
      {
        title: 'المدفوعات المستحقة',
        value: `${fmt.money(Math.round(outstandingMinor / 100))}`,
        icon: CreditCard,
      },
      {
        title: 'زوار الموقع',
        value: fmt.number(dashboardStats.siteVisitors ?? 0),
        icon: Globe,
        hint: `${fmt.number(dashboardStats.siteVisitorsToday ?? 0)} اليوم`,
      },
    ];

    const quickLinks = [
      { title: 'سجل التحديثات', url: '/changelog' },
      { title: 'إدارة العقارات', url: '/properties' },
      { title: 'تقارير المدفوعات', url: '/financial' },
      { title: 'الإعدادات', url: '/settings' },
    ];

    return (
      <div className="space-y-6 animate-fade-in">
        {/* Page title + status badges (reference: dashboard index header) */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className={`${pageTitleCls} text-foreground`}>لوحة التحكم</h1>
            <p className={pageSubtitleCls}>نظرة عامة على أداء العقارات والمستأجرين</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-viora-line bg-card px-2.5 py-1 text-xs text-muted-foreground">
              <Clock className="h-3 w-3" />
              {todayLabel}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-viora-gold px-2.5 py-1 text-xs font-medium text-viora-ivory">
              <Bell className="h-3 w-3" />
              {fmt.number(unreadNotifications)} تنبيهات
            </span>
          </div>
        </div>

        {/* Stats Grid — same 4 reference KPI cards (gold hairline + icon chip) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {adminStatCards.map((card) => (
            <StatCard
              key={card.title}
              label={card.title}
              value={card.value}
              icon={card.icon}
              tone="gold"
              hint={card.hint}
            />
          ))}
        </div>

        {/* Per-account revenue breakdown — every billable account (tenant
            companies + individual owners' billing shells), its subscription
            window, and lifetime revenue collected. */}
        <AccountRevenueTable />

        {/* آخر التنبيهات + اختصارات سريعة (reference: dashboard.index.tsx two-column) */}
        <NotificationsAndShortcuts
          notifications={recentNotifications}
          quickLinks={quickLinks}
          relativeTime={fmt.relative}
        />
      </div>
    );
  }

  // The owner dashboard (2026-08-20 «تبسيط كامل»): affiliation + a simplified
  // له/عليه summary + the three financial destinations, and nothing else. The
  // portfolio KPIs, insight widgets and bookings list that used to live here
  // were operational reporting on properties the owner does not operate — see
  // OwnerHome.tsx and the OWNER note in lib/route-permissions.ts.
  const ownerQuickLinks = [
    { title: 'التقارير المالية', url: '/financial' },
    { title: 'الحسابات الجارية', url: '/party-accounts' },
    { title: 'التقارير والتحليلات', url: '/reports' },
  ];

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Page title + status badges (reference: dashboard index header) */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className={`${pageTitleCls} text-foreground`}>
            {isOperator ? 'لوحة التحكم الرئيسية' : 'لوحة تحكم المالك'}
          </h1>
          <p className={pageSubtitleCls}>
            {isOperator
              ? 'نظرة عامة على أداء العقارات والعمليات اليومية'
              : 'شركة التشغيل التابع لها، وملخص ما لك وما عليك'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-viora-line bg-card px-2.5 py-1 text-xs text-muted-foreground">
            <Clock className="h-3 w-3" />
            {todayLabel}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-viora-gold px-2.5 py-1 text-xs font-medium text-viora-ivory">
            <Bell className="h-3 w-3" />
            {isOperator
              ? `${fmt.number(dashboardStats.pendingTasks)} مهمة معلّقة`
              : `${fmt.number(unreadCount)} تنبيهات`}
          </span>
        </div>
      </div>

      {/* The operating company sees a focused operational board; the owner
          sees the reports + financials + personal-data view below. */}
      {isOperator ? (
        <OperatorOverview />
      ) : (
        <>
          <OwnerHome />

          {/* آخر التنبيهات + اختصارات مالية (reference: dashboard.index.tsx two-column) */}
          <NotificationsAndShortcuts
            notifications={recentNotifications}
            quickLinks={ownerQuickLinks}
            relativeTime={fmt.relative}
          />
        </>
      )}
    </div>
  );
}

// Two-column panel mirroring the reference dashboard.index.tsx layout: recent
// notifications (bell rows with a relative-time badge) beside a short list of
// quick shortcuts (bordered row + arrow). Extracted so DashboardPageContent
// stays simple.
function NotificationsAndShortcuts({
  notifications,
  quickLinks,
  relativeTime,
}: {
  notifications: { id: string; title: string; titleAr: string; message: string; messageAr: string; createdAt: string }[];
  quickLinks: { title: string; url: string }[];
  relativeTime: (v: string) => string;
}) {
  const { language } = usePreferences();
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <SectionCard title="آخر التنبيهات" description="نظرة سريعة على أحدث الأحداث">
        {notifications.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">لا توجد تنبيهات بعد</p>
        ) : (
          <div className="space-y-4">
            {notifications.map((n) => (
              <div key={n.id} className="flex items-start gap-3 rounded-lg border border-viora-line p-3">
                <div className="mt-0.5 rounded-full bg-secondary p-1.5">
                  <Bell className="h-4 w-4 text-foreground" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-foreground">{pickText(n.title, n.titleAr, language)}</h4>
                    <span className="shrink-0 rounded-full border border-viora-line px-2 py-0.5 text-xs text-muted-foreground">
                      {relativeTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">{pickText(n.message, n.messageAr, language)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="اختصارات سريعة" description="وصول سريع للأقسام المستخدمة">
        <div className="space-y-2">
          {quickLinks.map((link) => (
            <a
              key={link.url}
              href={link.url}
              className="flex items-center justify-between rounded-lg border border-viora-line p-3 text-sm transition-colors hover:bg-accent"
            >
              <span className="font-medium text-foreground">{link.title}</span>
              <ArrowUpRight className="h-4 w-4 rotate-180 text-muted-foreground" />
            </a>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

// The dashboard aggregates revenue and operational KPIs — restricted to
// managers and owners; workers land on their task pages instead.
export default function DashboardPage() {
  return (
    <RouteGuard>
      <DashboardPageContent />
    </RouteGuard>
  );
}
