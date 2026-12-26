'use client';

// TaskToolbar — search + status/priority/assignee/date/type filters + sort +
// view switcher for the Operational Task Workspace. Owns its own (debounced)
// search input; every other control is fully controlled by the page via
// `filters`/`onChange`. On mobile the filter pills collapse behind a
// disclosure button (search + view switcher stay visible) so the toolbar
// never crowds a small screen.
//
// Layout: one contained card (rounded-2xl bg-card shadow-soft, like every
// other surface in this module). Filters are compact pill-shaped selects
// that size to their content — deliberately NOT taskSelectCls, whose w-full
// made each select swallow a whole row of the wrapping flex container. A
// pill highlights (gold tint) while its filter is narrowing something, so a
// glance at the bar shows what's currently filtered.

import { useEffect, useState } from 'react';
import { LayoutGrid, List, Table2, Search, SlidersHorizontal, X, ChevronDown } from 'lucide-react';
import { TaskType, TaskStatus, MaintenanceFaultType } from '@/types';
import { TaskFilters, TaskSortKey, TaskViewMode, DEFAULT_TASK_FILTERS, STATUS_KEY } from '@/lib/tasks/derive';
import { FAULT_TYPES, FAULT_TYPE_KEYS } from '@/lib/tasks/fault-types';
import { taskInputCls } from './task-ui';
import { badgeMicroCls } from '../ui/typography';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

const VIEW_OPTIONS: { key: TaskViewMode; icon: typeof LayoutGrid; labelKey: TranslationKey }[] = [
  { key: 'board', icon: LayoutGrid, labelKey: 'tasks.view.board' },
  { key: 'list', icon: List, labelKey: 'tasks.view.list' },
  { key: 'table', icon: Table2, labelKey: 'tasks.view.table' },
];

/** The 5 fine-grained statuses, offered alongside the 3 coarse board columns
 *  the summary cards drive — e.g. this is the only way to filter to exactly
 *  'approved' vs the KPI cards' combined "مكتملة" (completed+approved). */
const STATUSES: TaskStatus[] = ['new', 'assigned', 'in_progress', 'completed', 'approved'];

// Priority was removed from the tasks UI entirely (user request) — the
// pipeline's filters.priority/sort='priority' still exist in derive.ts as
// pure logic, but no control here offers them anymore.
const SORT_OPTIONS: { key: TaskSortKey; labelKey: TranslationKey }[] = [
  { key: 'due', labelKey: 'tasks.sort.due' },
  { key: 'newest', labelKey: 'tasks.sort.newest' },
  { key: 'updated', labelKey: 'tasks.sort.updated' },
];

/** Count of non-default filter fields (excludes `q`, which has its own input). */
function activeFilterCount(filters: TaskFilters): number {
  let n = 0;
  if (filters.status !== 'all') n++;
  if (filters.overdueOnly) n++;
  if (filters.assignee !== 'all') n++;
  if (filters.date !== 'all') n++;
  if (filters.type !== 'all') n++;
  if (filters.fault !== 'all') n++;
  return n;
}

/**
 * A compact pill-shaped native <select>. `appearance-none` hides the browser
 * arrow, so a ChevronDown is overlaid at the inline-end (the select's own
 * pe-7 reserves the room). Sizes to its selected option's text — never
 * w-full, which is what previously stacked every filter on its own row.
 */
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
        className={`h-8 cursor-pointer appearance-none rounded-full border ps-3 pe-7 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
          active
            ? 'border-primary/40 bg-primary/10 text-foreground'
            : 'border-input bg-surface text-muted-foreground hover:border-primary/30 hover:text-foreground'
        }`}
      >
        {children}
      </select>
      <ChevronDown
        size={13}
        className={`pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 ${active ? 'text-primary' : 'text-muted-foreground/60'}`}
      />
    </span>
  );
}

export default function TaskToolbar({
  filters,
  onChange,
  sort,
  onSortChange,
  view,
  onViewChange,
  assigneeOptions,
  typeOptions,
  t,
}: {
  filters: TaskFilters;
  onChange: (filters: TaskFilters) => void;
  sort: TaskSortKey;
  onSortChange: (sort: TaskSortKey) => void;
  view: TaskViewMode;
  onViewChange: (view: TaskViewMode) => void;
  assigneeOptions: { value: string; label: string }[];
  typeOptions: { key: TaskType; labelAr: string }[];
  t: (key: TranslationKey) => string;
}) {
  const [q, setQ] = useState(filters.q);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Keep the local input in sync if filters.q changes from OUTSIDE this
  // component (e.g. the "مسح الفلاتر" empty-state action, or a KPI reset) —
  // adjusted during render rather than via an effect, per React's own
  // "adjusting state when a prop changes" guidance: comparing against the
  // last-seen prop value and calling setState mid-render is applied before
  // the browser paints, so it never flashes the stale text.
  const [lastSeenFiltersQ, setLastSeenFiltersQ] = useState(filters.q);
  if (filters.q !== lastSeenFiltersQ) {
    setLastSeenFiltersQ(filters.q);
    setQ(filters.q);
  }

  // Debounce the search text before it reaches the shared filter pipeline.
  useEffect(() => {
    const id = setTimeout(() => {
      if (q !== filters.q) onChange({ ...filters, q });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const activeCount = activeFilterCount(filters);

  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 shadow-soft">
      {/* Row 1 — search + (mobile) filters toggle + view switcher */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('tasks.search')}
            className={`${taskInputCls} ps-9`}
          />
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium shadow-sm transition-colors sm:hidden ${
            activeCount > 0 ? 'border-primary/40 bg-primary/10 text-primary' : 'border-input bg-surface text-muted-foreground'
          }`}
        >
          <SlidersHorizontal size={14} /> {t('tasks.filters')}
          {activeCount > 0 && (
            <span className={`rounded-full bg-primary px-1.5 text-primary-foreground ${badgeMicroCls}`}>{activeCount}</span>
          )}
        </button>

        {/* Segmented view switcher — active segment reads as a raised card. */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-secondary p-0.5">
          {VIEW_OPTIONS.map(({ key, icon: Icon, labelKey }) => (
            <button
              key={key}
              type="button"
              onClick={() => onViewChange(key)}
              title={t(labelKey)}
              aria-pressed={view === key}
              className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all ${
                view === key
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={15} />
              <span className="hidden md:inline">{t(labelKey)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Row 2 — filter pills + sort. Hidden on mobile until toggled. */}
      <div className={`${filtersOpen ? 'flex' : 'hidden'} flex-wrap items-center gap-1.5 border-t pt-3 sm:flex`}>
        <FilterPill
          value={filters.overdueOnly ? 'overdue' : filters.status}
          active={filters.status !== 'all' || filters.overdueOnly}
          onChange={(v) => {
            if (v === 'overdue') onChange({ ...filters, overdueOnly: true });
            else onChange({ ...filters, status: v as TaskFilters['status'], overdueOnly: false });
          }}
        >
          <option value="all">{t('tasks.filter.status')}: {t('tasks.filter.all')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{t(STATUS_KEY[s])}</option>
          ))}
          <option value="overdue">{t('tasks.overdue')}</option>
        </FilterPill>

        <FilterPill
          value={filters.type}
          active={filters.type !== 'all'}
          onChange={(v) =>
            // Leaving صيانة hides the fault pill — clear it too, or an invisible
            // filter would keep narrowing the list with no way to undo it.
            onChange({ ...filters, type: v as TaskType | 'all', fault: v === 'maintenance' ? filters.fault : 'all' })
          }
        >
          <option value="all">{t('tasks.allTypes')}</option>
          <option value="cleaning">{t('tasks.cleaning')}</option>
          <option value="maintenance">{t('tasks.maintenance')}</option>
          {typeOptions.map((c) => (
            <option key={c.key} value={c.key}>{c.labelAr}</option>
          ))}
        </FilterPill>

        {/* Fault classification — only meaningful on maintenance reports, so
            the pill appears once the type filter is narrowed to صيانة (this is
            what the retired /maintenance dashboard's category tiles did). */}
        {filters.type === 'maintenance' && (
          <FilterPill
            value={filters.fault}
            active={filters.fault !== 'all'}
            onChange={(v) => onChange({ ...filters, fault: v as MaintenanceFaultType | 'all' })}
          >
            <option value="all">{t('tasks.filter.fault')}: {t('tasks.filter.all')}</option>
            {FAULT_TYPE_KEYS.map((key) => (
              <option key={key} value={key}>{FAULT_TYPES[key].labelAr}</option>
            ))}
          </FilterPill>
        )}

        <FilterPill
          value={filters.assignee}
          active={filters.assignee !== 'all'}
          onChange={(v) => onChange({ ...filters, assignee: v })}
        >
          <option value="all">{t('tasks.filter.assignee')}: {t('tasks.filter.all')}</option>
          <option value="unassigned">{t('tasks.filter.unassigned')}</option>
          {assigneeOptions.map((a) => (
            <option key={a.value} value={a.value}>{a.label}</option>
          ))}
        </FilterPill>

        <FilterPill
          value={filters.date}
          active={filters.date !== 'all'}
          onChange={(v) => onChange({ ...filters, date: v })}
        >
          <option value="all">{t('tasks.filter.date')}: {t('tasks.filter.all')}</option>
          <option value="today">{t('tasks.filter.today')}</option>
          <option value="week">{t('tasks.filter.week')}</option>
        </FilterPill>

        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_TASK_FILTERS, q: filters.q })}
            className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
          >
            <X size={13} /> {t('tasks.clearFilters')}
          </button>
        )}

        {/* Sort lives visually apart from the filters — it re-orders, never narrows. */}
        <span className="ms-auto flex items-center gap-1.5">
          <span className="hidden h-5 w-px bg-border sm:block" />
          <FilterPill value={sort} onChange={(v) => onSortChange(v as TaskSortKey)}>
            {SORT_OPTIONS.map((s) => (
              <option key={s.key} value={s.key}>{t('tasks.sort')}: {t(s.labelKey)}</option>
            ))}
          </FilterPill>
        </span>
      </div>
    </div>
  );
}
