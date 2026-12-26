'use client';

// /locks — Smart Lock Management Dashboard (redesign). Visual/UX rebuild of
// the previous single-list page, inspired by design-boost-glow.lovable.app
// and following the same architectural pattern the tasks module's
// Operational Task Workspace redesign established: a scoped warm theme
// (.locks-theme, aliased to .tasks-theme's palette), an edge-to-edge shell,
// clickable KPI cards that double as filters, a search+filter toolbar, a
// side drawer for details instead of a centered modal, skeleton loading,
// and two distinct empty states.
//
// All business logic, store wiring, API contracts, and permissions are
// unchanged from the pre-redesign page: RouteGuard + route-permissions.ts
// still gate this route to admin/operator, the store's smartLocks/
// accessCodes/accessLogs/units/properties slices and their actions
// (addSmartLock, unlockSmartLock, refreshSmartLock, refreshLocksData,
// revokeAccessCode, updateSmartLock, deleteSmartLock, createAccessCode) are
// untouched, and the 12s polling refresh is preserved verbatim. AddLockModal
// moved to its own file (components/locks/AddLockModal.tsx) with its logic
// unchanged; LockDetailModal was replaced by LockDetailDrawer.

import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import RouteGuard from '@/components/layout/RouteGuard';
import {
  LockFilters,
  LockKpiKey,
  LockSortKey,
  DEFAULT_LOCK_FILTERS,
  decorateLocks,
  applyLockFilters,
  sortLocks,
  lockKpiCounts,
} from '@/lib/locks/derive';
import LockSummaryCards from '@/components/locks/LockSummaryCards';
import LockToolbar from '@/components/locks/LockToolbar';
import LockCard from '@/components/locks/LockCard';
import LockSkeleton from '@/components/locks/LockSkeleton';
import LocksEmptyState from '@/components/locks/LocksEmptyState';
import LockDetailDrawer from '@/components/locks/LockDetailDrawer';
import GenerateCodeFlow from '@/components/locks/GenerateCodeFlow';
import AddLockModal from '@/components/locks/AddLockModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { pageTitleSmCls, pageSubtitleCls } from '@/components/ui/typography';
import { lockButtonCls, lockButtonSecondaryCls, chipCls, chipToneCls } from '@/components/locks/lock-ui';
import { Lock, Plus, RefreshCw, ShieldCheck, LockOpen } from 'lucide-react';

function LocksPageContent() {
  const hydrated = useAppStore((s) => s.hydrated);
  const smartLocks = useAppStore((s) => s.smartLocks);
  const accessCodes = useAppStore((s) => s.accessCodes);
  const accessLogs = useAppStore((s) => s.accessLogs);
  const units = useAppStore((s) => s.units);
  const properties = useAppStore((s) => s.properties);
  const lockProviderLive = useAppStore((s) => s.lockProviderLive);
  const refreshLocksData = useAppStore((s) => s.refreshLocksData);
  const unlockSmartLock = useAppStore((s) => s.unlockSmartLock);

  const [filters, setFilters] = useState<LockFilters>(DEFAULT_LOCK_FILTERS);
  const [sort, setSort] = useState<LockSortKey>('newest');
  const [detailLockId, setDetailLockId] = useState<string | null>(null);
  const [showCodeFlow, setShowCodeFlow] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Briefly highlights a just-added lock so it's obvious where it landed —
  // newest-first order alone isn't enough to catch the eye in a long grid.
  const [highlightLockId, setHighlightLockId] = useState<string | null>(null);
  const [confirmUnlockLockId, setConfirmUnlockLockId] = useState<string | null>(null);
  const [busyUnlockId, setBusyUnlockId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Light polling — no push/websocket layer exists, so a "near real-time"
  // access log is approximated by a periodic refetch while this page is open.
  useEffect(() => {
    const t = setInterval(refreshLocksData, 12_000);
    return () => clearInterval(t);
  }, [refreshLocksData]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const decorated = useMemo(
    () => decorateLocks(smartLocks, units, properties, accessCodes, accessLogs, lockProviderLive),
    [smartLocks, units, properties, accessCodes, accessLogs, lockProviderLive],
  );

  // KPI counts respect search + property but NOT the status filter, so the
  // cards always sum to what's listed below once a status pill narrows it.
  const kpiBaseRows = useMemo(
    () => applyLockFilters(decorated, { ...filters, status: 'all' }),
    [decorated, filters],
  );
  const counts = useMemo(() => lockKpiCounts(kpiBaseRows), [kpiBaseRows]);

  const sortedRows = useMemo(
    () => sortLocks(applyLockFilters(decorated, filters), sort),
    [decorated, filters, sort],
  );

  const activeKpi: LockKpiKey | null =
    filters.status === 'online' ? 'online'
    : filters.status === 'offline' ? 'offline'
    : filters.status === 'has_codes' ? 'activeCodes'
    : filters.status === 'low_battery' ? 'lowBattery'
    : filters.status === 'attention' ? 'attention'
    : null;

  const handleKpiSelect = (key: LockKpiKey | null) => {
    const statusMap: Partial<Record<LockKpiKey, LockFilters['status']>> = {
      online: 'online',
      offline: 'offline',
      activeCodes: 'has_codes',
      lowBattery: 'low_battery',
      attention: 'attention',
    };
    setFilters((f) => ({ ...f, status: key ? (statusMap[key] ?? 'all') : 'all' }));
  };

  const propertyOptions = useMemo(() => {
    const ids = new Set<string>();
    smartLocks.forEach((l) => {
      const unit = units.find((u) => u.id === l.unitId);
      if (unit) ids.add(unit.propertyId);
    });
    return properties
      .filter((p) => ids.has(p.id))
      .map((p) => ({ value: p.id, label: p.nameAr || p.name }));
  }, [smartLocks, units, properties]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshLocksData();
      flash('تم تحديث البيانات');
    } catch {
      flash('تعذّر تحديث البيانات');
    } finally {
      setRefreshing(false);
    }
  };

  const confirmUnlockLock = smartLocks.find((l) => l.id === confirmUnlockLockId) ?? null;

  const handleUnlockConfirm = async () => {
    if (!confirmUnlockLock) return;
    setBusyUnlockId(confirmUnlockLock.id);
    const ok = await unlockSmartLock(confirmUnlockLock.id);
    setBusyUnlockId(null);
    setConfirmUnlockLockId(null);
    flash(ok ? `تم فتح "${confirmUnlockLock.name}" (محاكاة)` : `تعذّر فتح "${confirmUnlockLock.name}"`);
  };

  if (!hydrated) {
    return (
      <div className="locks-theme -m-4 min-h-screen bg-background p-6 lg:-m-6">
        <LockSkeleton />
      </div>
    );
  }

  return (
    // Negative margins cancel the dashboard shell's own content padding
    // (`p-4 lg:p-6` on its <main>, see (dashboard)/layout.tsx) so this
    // header can span edge-to-edge, matching the tasks module's redesign.
    <div className="locks-theme -m-4 min-h-screen bg-background lg:-m-6">
      <header className="border-b border-border/60 bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md shadow-primary/25">
              <Lock className="size-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className={pageTitleSmCls}>إدارة الأقفال الذكية</h1>
                <span className={`${chipCls} ${lockProviderLive ? chipToneCls.success : chipToneCls.neutral}`}>
                  <ShieldCheck className="size-3" />
                  {lockProviderLive ? 'متصل بأجهزة حقيقية (TTLock)' : 'وضع المحاكاة'}
                </span>
              </div>
              <p className={`mt-0.5 ${pageSubtitleCls}`}>
                تحكّم عن بُعد، تابع حالة الاتصال والبطارية، وأدر رموز الدخول المؤقتة لكل الأقفال من مكان واحد.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={handleRefresh} disabled={refreshing} className={lockButtonSecondaryCls}>
              <RefreshCw className={refreshing ? 'animate-spin' : ''} /> تحديث
            </button>
            <button onClick={() => setShowAddModal(true)} className={lockButtonSecondaryCls}>
              <Plus /> إضافة قفل
            </button>
            <button onClick={() => setShowCodeFlow(true)} className={lockButtonCls}>
              <Plus /> رمز دخول جديد
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <LockSummaryCards counts={counts} active={activeKpi} onSelect={handleKpiSelect} />

        <LockToolbar
          filters={filters}
          onChange={setFilters}
          sort={sort}
          onSortChange={setSort}
          propertyOptions={propertyOptions}
        />

        {smartLocks.length === 0 ? (
          <LocksEmptyState kind="noLocks" onAddLock={() => setShowAddModal(true)} />
        ) : sortedRows.length === 0 ? (
          <LocksEmptyState kind="noMatches" onClearFilters={() => setFilters(DEFAULT_LOCK_FILTERS)} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {sortedRows.map((row) => (
              <LockCard
                key={row.lock.id}
                row={row}
                highlighted={row.lock.id === highlightLockId}
                unlockBusy={busyUnlockId === row.lock.id}
                onOpen={() => setDetailLockId(row.lock.id)}
                onUnlockRequest={() => setConfirmUnlockLockId(row.lock.id)}
              />
            ))}
          </div>
        )}
      </main>

      <LockDetailDrawer lockId={detailLockId} onClose={() => setDetailLockId(null)} onFlash={flash} />

      {showCodeFlow && <GenerateCodeFlow onClose={() => setShowCodeFlow(false)} onDone={flash} />}

      {showAddModal && (
        <AddLockModal
          onClose={() => setShowAddModal(false)}
          onDone={(lockId, msg) => {
            flash(msg);
            if (lockId) {
              setHighlightLockId(lockId);
              setTimeout(() => setHighlightLockId((h) => (h === lockId ? null : h)), 5000);
            }
          }}
        />
      )}

      <ConfirmDialog
        open={!!confirmUnlockLock}
        title="تأكيد الفتح عن بُعد"
        message={<>سيتم إرسال أمر فتح فوري إلى القفل <strong>&quot;{confirmUnlockLock?.name}&quot;</strong>. تأكيد الفتح؟</>}
        confirmLabel="فتح الآن"
        tone="primary"
        icon={LockOpen}
        busy={!!busyUnlockId}
        onConfirm={handleUnlockConfirm}
        onClose={() => setConfirmUnlockLockId(null)}
      />

      {toast && (
        <div className="fixed bottom-6 end-1/2 z-[90] -translate-x-1/2 rounded-full bg-foreground px-5 py-2.5 text-sm font-medium text-background shadow-[var(--shadow-card-lift)]">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function LocksPage() {
  return (
    <RouteGuard>
      <LocksPageContent />
    </RouteGuard>
  );
}
