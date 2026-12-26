'use client';

// LockToolbar — search + status/property filters + sort, in one
// `.surface-card` shell. Filters are pill-shaped native <select>s that size
// to their content (never w-full, which would stack each on its own row),
// tinted gold while narrowing so a glance at the bar shows what's filtered.
// On mobile the filter row collapses behind a disclosure with an
// active-count badge; search stays visible.

import { useEffect, useState } from 'react';
import { Search, SlidersHorizontal, X, ChevronDown } from 'lucide-react';
import { LockFilters, LockSortKey, LockStatusFilter, DEFAULT_LOCK_FILTERS } from '@/lib/locks/derive';
import { lockInputCls } from './lock-ui';

// Every value a KPI card can set on filters.status needs a matching
// <option> here too — otherwise clicking a card sets a status the <select>
// has no option for, and the browser silently falls back to showing the
// first option as "selected" even though it isn't, desyncing the pill's
// visible state from the actual active filter.
const STATUS_OPTIONS: { value: LockStatusFilter; label: string }[] = [
  { value: 'online', label: 'متصلة' },
  { value: 'offline', label: 'غير متصلة' },
  { value: 'low_battery', label: 'بطارية منخفضة' },
  { value: 'not_linked', label: 'بلا معرّف TTLock' },
  { value: 'has_codes', label: 'لديها رموز نشطة' },
  { value: 'attention', label: 'تحتاج انتباه' },
];

const SORT_OPTIONS: { key: LockSortKey; label: string }[] = [
  { key: 'newest', label: 'الأحدث' },
  { key: 'name', label: 'الاسم' },
  { key: 'battery', label: 'البطارية' },
];

function activeFilterCount(filters: LockFilters): number {
  let n = 0;
  if (filters.status !== 'all') n++;
  if (filters.propertyId !== 'all') n++;
  return n;
}

/** Compact pill-shaped native <select>. `appearance-none` hides the browser
 *  arrow; a ChevronDown is overlaid at the inline-end (the select's own pe-8
 *  reserves the room). */
function FilterPill({
  value,
  onChange,
  active = false,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="relative inline-flex">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`h-9 cursor-pointer appearance-none rounded-full border ps-4 pe-8 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
          active
            ? 'border-primary/40 bg-primary/10 text-foreground'
            : 'border-border/70 bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground'
        }`}
      >
        {children}
      </select>
      <ChevronDown
        className={`pointer-events-none absolute end-3 top-1/2 size-3.5 -translate-y-1/2 ${active ? 'text-primary' : 'text-muted-foreground/60'}`}
      />
    </span>
  );
}

export default function LockToolbar({
  filters,
  onChange,
  sort,
  onSortChange,
  propertyOptions,
}: {
  filters: LockFilters;
  onChange: (filters: LockFilters) => void;
  sort: LockSortKey;
  onSortChange: (sort: LockSortKey) => void;
  propertyOptions: { value: string; label: string }[];
}) {
  const [q, setQ] = useState(filters.q);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Keep the local input in sync when filters.q changes from OUTSIDE this
  // component (the empty-state "مسح الفلاتر" action, a KPI reset) — adjusted
  // during render rather than in an effect, per React's own "adjusting state
  // when a prop changes" guidance, so it never flashes the stale text.
  const [lastSeenFiltersQ, setLastSeenFiltersQ] = useState(filters.q);
  if (filters.q !== lastSeenFiltersQ) {
    setLastSeenFiltersQ(filters.q);
    setQ(filters.q);
  }

  useEffect(() => {
    const id = setTimeout(() => {
      if (q !== filters.q) onChange({ ...filters, q });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const activeCount = activeFilterCount(filters);

  return (
    <div className="surface-card space-y-3 p-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-4 text-muted-foreground/70" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث باسم القفل أو الوحدة أو العقار"
            className={`${lockInputCls} ps-10`}
          />
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-xs font-medium shadow-sm transition-colors sm:hidden ${
            activeCount > 0
              ? 'border-primary/40 bg-primary/10 text-primary'
              : 'border-border/70 bg-card text-muted-foreground'
          }`}
        >
          <SlidersHorizontal className="size-3.5" /> فلاتر
          {activeCount > 0 && (
            <span className="code-chip rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
              {activeCount}
            </span>
          )}
        </button>
      </div>

      <div className={`${filtersOpen ? 'flex' : 'hidden'} flex-wrap items-center gap-2 border-t border-border/60 pt-3 sm:flex`}>
        <FilterPill
          value={filters.status}
          active={filters.status !== 'all'}
          onChange={(v) => onChange({ ...filters, status: v as LockStatusFilter })}
        >
          <option value="all">الحالة: الكل</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </FilterPill>

        {propertyOptions.length > 0 && (
          <FilterPill
            value={filters.propertyId}
            active={filters.propertyId !== 'all'}
            onChange={(v) => onChange({ ...filters, propertyId: v })}
          >
            <option value="all">العقار: الكل</option>
            {propertyOptions.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </FilterPill>
        )}

        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_LOCK_FILTERS, q: filters.q })}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
          >
            <X className="size-3.5" /> مسح الفلاتر
          </button>
        )}

        {/* Sort sits apart from the filters — it re-orders, never narrows. */}
        <span className="ms-auto flex items-center gap-2">
          <span className="hidden h-5 w-px bg-border sm:block" />
          <FilterPill value={sort} onChange={(v) => onSortChange(v as LockSortKey)}>
            {SORT_OPTIONS.map((s) => (
              // "ترتيب" kept as its own text node so the AutoTranslator's
              // DOM walk matches each word against its own dictionary entry.
              <option key={s.key} value={s.key}>{'ترتيب'}: {s.label}</option>
            ))}
          </FilterPill>
        </span>
      </div>
    </div>
  );
}
