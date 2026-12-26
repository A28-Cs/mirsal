'use client';

// VIORA — مزامنة القنوات (platform admin console)
//
// Rebuilt 2026-08-22 around what this page is actually for: fulfilling the
// connection requests operating companies submit from their property cards.
//
// It used to be a scroll of four unrelated panels — aggregated platform cards
// and a per-unit iCal accordion whose toggles wrote to client-only store state
// and persisted nothing, a legacy publish-to-OTA panel, and a WhatsApp
// connection box that had nothing to do with channels at all. All of that is
// gone; what a request needs is a queue, a review panel, and the list of
// properties already provisioned in Channex.
//
// Admin-only (ROUTE_ACCESS['/channels']): fulfilling a request means acting in
// VIORA's own Channex account, which no operating company may reach.
//
// 2026-08-23: the account-wide "ربط القنوات عبر Channex" panel that used to sit
// under the queue is gone. It listed EVERY property with a ربط / مزامنة كاملة
// button, including the ones nobody had asked to distribute — provisioning them
// in Channex for no reason. Those two buttons now live inside the request that
// asked for them (step ١ of ChannelRequestDrawer), which is the only place they
// mean anything.

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import ChannelRequestDrawer from '@/components/channels/ChannelRequestDrawer';
import { platformBrand } from '@/components/channels/platform-brand';
import { requestStatusMeta } from '@/components/channels/request-status';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import {
  cardTitleCls,
  metaCls,
  badgeCls,
  emptyStateCls,
  pageTitleSmCls,
  buttonCls,
} from '@/components/ui/typography';
import type { ChannelConnectionRequest, ChannelRequestStatus } from '@/types';
import {
  Link2,
  RefreshCw,
  Shield,
  Inbox,
  Loader2,
  Search,
  Clock,
  CheckCircle2,
  Building2,
  ChevronLeft,
} from 'lucide-react';

/** Toolbar tabs. `open` collapses every status still needing an admin. */
type Tab = 'open' | 'awaiting' | 'connected' | 'closed' | 'all';

const TABS: { key: Tab; label: string }[] = [
  { key: 'open', label: 'تحتاج إجراء' },
  { key: 'awaiting', label: 'بانتظار العميل' },
  { key: 'connected', label: 'متصلة' },
  { key: 'closed', label: 'مغلقة' },
  { key: 'all', label: 'الكل' },
];

const TAB_STATUSES: Record<Tab, ChannelRequestStatus[] | null> = {
  open: ['pending', 'awaiting_link', 'failed'],
  // The ball is in the operator's court here: the link exists, the host has to
  // open it. Separated from "تحتاج إجراء" so the admin's queue stays truthful.
  awaiting: ['link_sent', 'in_progress'],
  connected: ['connected'],
  closed: ['rejected', 'cancelled'],
  all: null,
};

function ChannelsPageContent() {
  const router = useRouter();
  const { currentUser } = useAppStore();
  const fmt = useFormat();

  const [requests, setRequests] = useState<ChannelConnectionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('open');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dashboardUrl, setDashboardUrl] = useState('https://app.channex.io');
  const [connectedProperties, setConnectedProperties] = useState(0);

  const isAdmin = currentUser?.role === 'admin';

  async function load() {
    setLoading(true);
    try {
      const [requestsRes, propertiesRes] = await Promise.all([
        fetch('/api/channel-manager/channex/connection-requests', {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/channel-manager/channex/properties', {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);
      const requestsJson = await requestsRes.json();
      if (requestsJson?.ok) setRequests(requestsJson.data as ChannelConnectionRequest[]);

      const propertiesJson = await propertiesRes.json();
      if (propertiesJson?.ok) {
        if (propertiesJson.data?.dashboardUrl) setDashboardUrl(propertiesJson.data.dashboardUrl);
        setConnectedProperties(
          (propertiesJson.data?.properties ?? []).filter(
            (p: { connected: boolean }) => p.connected,
          ).length,
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Deferred out of the effect body: the loader flips `loading` synchronously,
    // which would otherwise cascade a second render before the first paint.
    queueMicrotask(() => {
      if (isAdmin) load();
      else setLoading(false);
    });
  }, [isAdmin]);

  const kpis = useMemo(() => {
    const count = (statuses: ChannelRequestStatus[]) =>
      requests.filter((r) => statuses.includes(r.status)).length;
    return {
      open: count(['pending', 'awaiting_link', 'failed']),
      awaiting: count(['link_sent', 'in_progress']),
      connected: count(['connected']),
      failed: count(['failed']),
    };
  }, [requests]);

  const visible = useMemo(() => {
    const statuses = TAB_STATUSES[tab];
    const q = query.trim().toLowerCase();
    return requests.filter((r) => {
      if (statuses && !statuses.includes(r.status)) return false;
      if (!q) return true;
      return (
        (r.propertyName ?? '').toLowerCase().includes(q) ||
        (r.companyName ?? '').toLowerCase().includes(q) ||
        r.channelTitle.toLowerCase().includes(q) ||
        (r.requesterName ?? '').toLowerCase().includes(q)
      );
    });
  }, [requests, tab, query]);

  const selected = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? null,
    [requests, selectedId],
  );

  function applyUpdate(next: ChannelConnectionRequest) {
    setRequests((prev) => prev.map((r) => (r.id === next.id ? next : r)));
  }

  // Direct-URL guard beyond RouteGuard: the page body itself acts in VIORA's
  // Channex account, so it renders for nobody else even if the route map drifts.
  if (currentUser && !isAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center text-center animate-fade-in">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
          <Shield size={28} className="text-destructive" />
        </div>
        <h2 className={`${pageTitleSmCls} text-foreground`}>غير مصرّح بالوصول</h2>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          إدارة مزامنة القنوات متاحة لإدارة المنصة فقط. اطلب المزامنة من بطاقة العقار.
        </p>
        <button
          onClick={() => router.push('/properties')}
          className={`mt-5 rounded-lg bg-[var(--viora-primary)] px-5 py-2.5 text-white hover:bg-[var(--viora-primary-dark)] ${buttonCls}`}
        >
          الذهاب للعقارات
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge="قنوات التوزيع"
        badgeIcon={Link2}
        title="مزامنة القنوات"
        description="طلبات ربط العقارات بمنصات الحجز — راجع الطلب ونفّذ الربط على Channex."
        actions={
          <button onClick={load} className="lux-btn-outline" disabled={loading}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            تحديث
          </button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="طلبات تحتاج إجراء"
          value={fmt.number(kpis.open)}
          icon={Inbox}
          tone={kpis.open > 0 ? 'warning' : 'gold'}
          hint={kpis.failed > 0 ? `${fmt.number(kpis.failed)} منها متعثّر` : undefined}
          onClick={() => setTab('open')}
        />
        <StatCard
          label="بانتظار العميل"
          value={fmt.number(kpis.awaiting)}
          icon={Clock}
          tone="gold"
          onClick={() => setTab('awaiting')}
        />
        <StatCard
          label="قنوات متصلة"
          value={fmt.number(kpis.connected)}
          icon={CheckCircle2}
          tone={kpis.connected > 0 ? 'success' : 'gold'}
          onClick={() => setTab('connected')}
        />
        <StatCard
          label="عقارات على Channex"
          value={fmt.number(connectedProperties)}
          icon={Building2}
          tone="gold"
        />
      </div>

      <SectionCard
        title="طلبات الربط"
        description="كل طلب يحمل بيانات المنصة التي أدخلها العميل — افتحه لتنفيذ الربط."
        bodyClassName="!p-0"
        actions={
          <div className="relative">
            <Search
              size={15}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بعقار أو شركة أو منصة…"
              aria-label="بحث في الطلبات"
              className="w-full rounded-xl border border-viora-line bg-background py-2 pe-3 ps-9 text-sm focus:border-viora-gold focus:outline-none sm:w-72"
            />
          </div>
        }
      >
        {/* Status tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-viora-line px-5 py-3">
          {TABS.map(({ key, label }) => {
            const statuses = TAB_STATUSES[key];
            const count = statuses
              ? requests.filter((r) => statuses.includes(r.status)).length
              : requests.length;
            return (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  tab === key
                    ? 'bg-viora-gold text-white'
                    : 'text-muted-foreground hover:bg-viora-gold-soft/25'
                }`}
              >
                {label}
                <span className="ms-1.5 opacity-70">{fmt.number(count)}</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className={`flex items-center justify-center gap-2 py-14 ${emptyStateCls}`}>
            <Loader2 size={18} className="animate-spin" /> جارٍ التحميل…
          </div>
        ) : visible.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <Inbox size={32} className="mx-auto mb-3 text-viora-gold opacity-50" />
            <p className={emptyStateCls}>
              {requests.length === 0
                ? 'لا توجد طلبات ربط بعد — ستظهر هنا فور إرسالها من بطاقة العقار.'
                : 'لا توجد طلبات في هذا التصنيف.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-viora-line">
            {visible.map((request) => {
              const brand = platformBrand(request.channelCode, request.channelTitle);
              const meta = requestStatusMeta(request.status);
              return (
                <li key={request.id}>
                  <button
                    onClick={() => setSelectedId(request.id)}
                    className="flex w-full items-center gap-3 p-4 text-start transition-colors hover:bg-viora-gold-soft/15"
                  >
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white shadow-sm"
                      style={{ backgroundColor: brand.color }}
                    >
                      {brand.initial}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className={`block truncate ${cardTitleCls} text-foreground`}>
                        {request.propertyName} · {request.channelTitle}
                      </span>
                      <span className={`block truncate ${metaCls}`}>
                        {request.companyName ?? 'بدون شركة'} · {request.requesterName ?? '—'} ·{' '}
                        {fmt.relative(request.createdAt)}
                      </span>
                    </span>

                    <span
                      className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 sm:inline-flex ${badgeCls} ${meta.className}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClassName}`} />
                      {meta.labelAr}
                    </span>

                    <ChevronLeft size={16} className="shrink-0 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {selected && (
        <ChannelRequestDrawer
          request={selected}
          dashboardUrl={dashboardUrl}
          onClose={() => setSelectedId(null)}
          onUpdated={applyUpdate}
          onPropertyProvisioned={load}
        />
      )}
    </div>
  );
}

export default function ChannelsPage() {
  return (
    <RouteGuard>
      <ChannelsPageContent />
    </RouteGuard>
  );
}
