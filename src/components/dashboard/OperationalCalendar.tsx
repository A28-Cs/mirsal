'use client';

// VIORA — Operational Calendar
//
// Aggregates all operational tasks (cleaning + maintenance + general + custom
// categories) into a visual calendar. Tasks render as color-coded, clickable
// events positioned by their scheduledDate — and, when a task defines a
// recurrence (daily / weekly / monthly), one event is rendered on EVERY
// occurrence day that falls inside the visible window. Events also surface
// their time window (start–end) when the task carries one.
//
// Supports Day / Week / Month views. Month is a bordered date grid (compact
// dot-indicator cells + tap-to-agenda below on mobile); Week/Day share a
// time-rail layout (tasks positioned by hour, with a separate "بدون وقت" lane
// for tasks that carry no start time). A dynamic category filter (All + every
// built-in and admin-defined custom category) narrows all three views, and
// clicking any event opens the full task details modal (with the quality
// checklist). Completed/approved tasks read as dimmed with a check mark;
// in-progress tasks get a softly pulsing dot — a glanceable status cue that
// deliberately stops short of a second color system (see taskStatusConfig).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import {
  resolveTaskCategory,
  taskStatusConfig,
  taskTypeCalendarConfig,
} from '@/lib/config';
import {
  CalendarViewMode,
  DAY_MS,
  dayMs,
  todayMs,
  startOfWeek,
  weekDays,
  monthGrid,
  shiftAnchor,
  viewTitle,
  AR_WEEKDAYS_SHORT,
  AR_WEEKDAYS,
} from '@/lib/calendar-utils';
import {
  expandTaskOccurrences,
  recurrenceLabelAr,
  isRecurring,
} from '@/lib/tasks/recurrence';
import { Task, TaskType, TaskCategory, ChecklistItem } from '@/types';
import TaskDetailModal from '@/components/tasks/TaskDetailModal';
import {
  CalendarDays,
  ListFilter,
  Repeat,
  Clock,
  Check,
  X,
} from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { sectionTitleCls, buttonCls, badgeCls, metaCls } from '@/components/ui/typography';

type TypeFilter = TaskType | 'all';
type Fmt = ReturnType<typeof useFormat>;

type Formatter = ReturnType<typeof useFormat>;

/** HH:MM (24h) for an ISO datetime; '' if absent/invalid. */
function fmtTime(iso: string | undefined, fmt: Formatter): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return fmt.with(d, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** The compact start–end (or single start) time window label for a task. */
function timeWindowLabel(task: Task, fmt: Formatter): string {
  const s = fmtTime(task.startTime, fmt);
  if (!s) return '';
  const e = fmtTime(task.endTime, fmt);
  return e ? `${s} – ${e}` : s;
}

/** `٨:٠٠ ص` / `8:00 AM` — a whole-hour gutter label for the time rail. */
function hourLabel(hour: number, fmt: Formatter): string {
  const d = new Date(2000, 0, 1, hour, 0, 0, 0);
  return fmt.with(d, { hour: 'numeric', minute: '2-digit', hour12: true });
}

/**
 * Light, deliberately non-colorful status cues layered on top of the category
 * color (see taskStatusConfig — statuses share one unified badge on purpose,
 * so completion/progress reads as opacity + icon, never a new hue).
 */
function statusVisual(status: Task['status']) {
  return {
    done: status === 'completed' || status === 'approved',
    active: status === 'in_progress',
  };
}

/**
 * A task materialised onto a specific calendar day. Recurring tasks appear on
 * multiple days; `isRecurringInstance` marks the non-original occurrences so we
 * can badge them.
 */
interface DayTask {
  task: Task;
  isRecurringInstance: boolean;
}

/** A DayTask that carries a resolved numeric time window (for rail layout). */
interface TimedDayTask extends DayTask {
  startHour: number;
  endHour: number;
}

/** Greedy overlap-lane packing for a single day's timed tasks. Simple by
 *  design — a handful of tasks per day is the expected case, so this doesn't
 *  attempt per-cluster lane counts, just one shared lane count for the day. */
function packLanes(items: TimedDayTask[]): (TimedDayTask & { lane: number; laneCount: number })[] {
  const sorted = [...items].sort((a, b) => a.startHour - b.startHour);
  const laneEnds: number[] = [];
  const withLane = sorted.map((it) => {
    let lane = laneEnds.findIndex((end) => end <= it.startHour);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.endHour);
    } else {
      laneEnds[lane] = it.endHour;
    }
    return { ...it, lane };
  });
  const laneCount = Math.max(1, laneEnds.length);
  return withLane.map((it) => ({ ...it, laneCount }));
}

export default function OperationalCalendar() {
  const { tasks, units, properties, users, currentUser, taskCategories, updateTask } = useAppStore();
  const fmt = useFormat();

  const [anchorMs, setAnchorMs] = useState(() => todayMs());
  const [view, setView] = useState<CalendarViewMode>('month');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);

  const today = todayMs();

  // ---- Visible window: the [fromMs, toMs] span the current view can render. ----
  // Recurring occurrences only need to be expanded within this window.
  const [fromMs, toMs] = useMemo<[number, number]>(() => {
    if (view === 'day') return [anchorMs, anchorMs];
    if (view === 'week') {
      const start = startOfWeek(anchorMs);
      return [start, start + 6 * DAY_MS];
    }
    // month: the padded 6-week grid may spill into adjacent months.
    const d = new Date(anchorMs);
    const cells = monthGrid(d.getUTCFullYear(), d.getUTCMonth());
    const real = cells.filter((c): c is number => c !== null);
    const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    // Grid always starts on the Sunday on/before the 1st and is a whole number
    // of weeks, so expand the window to the grid's true first/last cell.
    const gridStart = startOfWeek(first);
    const lastReal = real[real.length - 1] ?? first;
    const gridEnd = startOfWeek(lastReal) + 6 * DAY_MS;
    return [gridStart, gridEnd];
  }, [anchorMs, view]);

  // ---- Data: filter by category, expand recurrences, index by day. ----
  const visibleTasks = useMemo(
    () => tasks.filter((t) => typeFilter === 'all' || t.type === typeFilter),
    [tasks, typeFilter],
  );

  const tasksByDay = useMemo(() => {
    const map = new Map<number, DayTask[]>();
    const occurrences = expandTaskOccurrences(visibleTasks, fromMs, toMs);
    for (const occ of occurrences) {
      const ms = dayMs(occ.occurrenceDate);
      const arr = map.get(ms) ?? [];
      arr.push({ task: occ.task, isRecurringInstance: occ.isRecurringInstance });
      map.set(ms, arr);
    }
    // Sort each day's tasks: earlier start time first, then urgent priority top.
    const prio: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    for (const arr of map.values()) {
      arr.sort((a, b) => {
        const ta = a.task.startTime ?? '';
        const tb = b.task.startTime ?? '';
        if (ta && tb && ta !== tb) return ta < tb ? -1 : 1;
        if (ta && !tb) return -1;
        if (!ta && tb) return 1;
        return (prio[a.task.priority] ?? 9) - (prio[b.task.priority] ?? 9);
      });
    }
    return map;
  }, [visibleTasks, fromMs, toMs]);

  // Per-category counts for the filter chips (across ALL tasks, not windowed).
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tasks.length };
    for (const t of tasks) c[t.type] = (c[t.type] ?? 0) + 1;
    return c;
  }, [tasks]);

  // Live task-count subtitle under the title — phrased per the active view.
  const subtitle = useMemo(() => {
    if (view === 'month') {
      const d = new Date(anchorMs);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      let inMonthCount = 0;
      for (const [ms, arr] of tasksByDay) {
        const dd = new Date(ms);
        if (dd.getUTCFullYear() === y && dd.getUTCMonth() === m) inMonthCount += arr.length;
      }
      const todayInWindow = today >= fromMs && today <= toMs;
      const todayCount = tasksByDay.get(today)?.length ?? 0;
      return `${fmt.number(inMonthCount)} مهمة هذا الشهر${todayInWindow ? ` · ${fmt.number(todayCount)} اليوم` : ''}`;
    }
    if (view === 'week') {
      let count = 0;
      for (const arr of tasksByDay.values()) count += arr.length;
      return `${fmt.number(count)} مهمة هذا الأسبوع`;
    }
    const count = tasksByDay.get(anchorMs)?.length ?? 0;
    return `${fmt.number(count)} مهام في هذا اليوم`;
  }, [view, tasksByDay, anchorMs, today, fromMs, toMs, fmt]);

  // ---- Helpers ----
  const unitLabelOf = (unitId: string) => {
    const u = units.find((x) => x.id === unitId);
    const p = u ? properties.find((pp) => pp.id === u.propertyId) : null;
    return `${p?.nameAr ?? ''} — وحدة ${u?.unitNumber ?? ''}`.trim();
  };
  const assigneeName = (userId?: string) => {
    const u = users.find((x) => x.id === userId);
    if (!u) return undefined;
    return u.companyName ? `${u.companyName} — ${u.name}` : u.name;
  };

  // Toggle a checklist item from inside the detail modal (same rule as the
  // tasks page: only the assigned worker may tick, only while active).
  const toggleChecklistItem = (task: Task, itemId: string) => {
    if (!currentUser || task.assignedTo !== currentUser.id) return;
    const now = new Date().toISOString();
    const checklist: ChecklistItem[] = (task.checklist ?? []).map((c) =>
      c.id === itemId
        ? c.done
          ? { ...c, done: false, doneAt: undefined, doneBy: undefined }
          : { ...c, done: true, doneAt: now, doneBy: currentUser.id }
        : c,
    );
    updateTask(task.id, { checklist });
  };

  const prev = () => setAnchorMs((m) => shiftAnchor(m, view, -1));
  const next = () => setAnchorMs((m) => shiftAnchor(m, view, 1));
  const goToday = () => setAnchorMs(todayMs());

  // Filter chips: All + built-ins (cleaning/maintenance/general) + custom cats.
  const filters: { key: TypeFilter; label: string; count: number }[] = useMemo(() => {
    const builtinKeys = Object.keys(taskTypeCalendarConfig) as TaskType[];
    const customKeys = taskCategories.map((c) => c.key);
    const out: { key: TypeFilter; label: string; count: number }[] = [
      { key: 'all', label: 'الكل', count: counts.all ?? 0 },
    ];
    for (const k of [...builtinKeys, ...customKeys]) {
      const cat = resolveTaskCategory(k, taskCategories);
      out.push({ key: k, label: cat.labelAr, count: counts[k] ?? 0 });
    }
    return out;
  }, [counts, taskCategories]);

  // Legend entries: built-ins + custom categories.
  const legendEntries: { key: string; labelAr: string; dot: string }[] = useMemo(() => {
    const builtinKeys = Object.keys(taskTypeCalendarConfig);
    const customKeys = taskCategories.map((c) => c.key);
    return [...builtinKeys, ...customKeys].map((k) => {
      const cat = resolveTaskCategory(k, taskCategories);
      return { key: k, labelAr: cat.labelAr, dot: cat.dot };
    });
  }, [taskCategories]);

  const viewTabs: { key: CalendarViewMode; label: string }[] = [
    { key: 'month', label: 'شهري' },
    { key: 'week', label: 'أسبوعي' },
    { key: 'day', label: 'يومي' },
  ];

  return (
    <div className="dashboard-card p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 mb-5">
        <CalendarHeader
          subtitle={subtitle}
          view={view}
          setView={setView}
          viewTabs={viewTabs}
          onPrev={prev}
          onNext={next}
          title={viewTitle(anchorMs, view)}
          onToday={goToday}
        />
        <FilterChips
          filters={filters}
          typeFilter={typeFilter}
          setTypeFilter={setTypeFilter}
          taskCategories={taskCategories}
          fmt={fmt}
        />
      </div>

      {/* Views */}
      {view === 'month' && (
        <MonthView
          anchorMs={anchorMs}
          today={today}
          tasksByDay={tasksByDay}
          onSelect={setDetailTaskId}
          unitLabelOf={unitLabelOf}
          taskCategories={taskCategories}
        />
      )}
      {view === 'week' && (
        <TimeRailView
          variant="week"
          days={weekDays(anchorMs)}
          today={today}
          tasksByDay={tasksByDay}
          onSelect={setDetailTaskId}
          unitLabelOf={unitLabelOf}
          taskCategories={taskCategories}
        />
      )}
      {view === 'day' && (
        <TimeRailView
          variant="day"
          days={[anchorMs]}
          today={today}
          tasksByDay={tasksByDay}
          onSelect={setDetailTaskId}
          unitLabelOf={unitLabelOf}
          taskCategories={taskCategories}
        />
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 pt-4 border-t border-border">
        {legendEntries.map((e) => (
          <div key={e.key} className="flex items-center gap-1.5">
            <div className={`size-2.5 rounded-full ${e.dot}`} />
            <span className="text-xs text-muted-foreground">{e.labelAr}</span>
          </div>
        ))}
        <span className="flex items-center gap-1 text-xs text-muted-foreground/70">
          <Repeat size={12} /> مهمة متكررة
        </span>
        <span className="text-xs text-muted-foreground/70">· انقر على أي مهمة لعرض التفاصيل</span>
      </div>

      {/* Task Details Modal (opens on event click) */}
      {detailTaskId && (() => {
        const task = tasks.find((t) => t.id === detailTaskId);
        if (!task) return null;
        return (
          <TaskDetailModal
            task={task}
            currentUser={currentUser}
            unitLabel={unitLabelOf(task.unitId)}
            assigneeName={assigneeName(task.assignedTo)}
            onClose={() => setDetailTaskId(null)}
            onToggleChecklistItem={(itemId) => toggleChecklistItem(task, itemId)}
          />
        );
      })()}
    </div>
  );
}

// ---- Header: icon chip + title/subtitle, view toggle, nav, "اليوم" ----
function CalendarHeader({
  subtitle, view, setView, viewTabs, onPrev, onNext, title, onToday,
}: {
  subtitle: string;
  view: CalendarViewMode;
  setView: (v: CalendarViewMode) => void;
  viewTabs: { key: CalendarViewMode; label: string }[];
  onPrev: () => void;
  onNext: () => void;
  title: string;
  onToday: () => void;
}) {
  const { Prev, Next } = useDirectionalIcons();
  return (
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="lux-icon-chip size-11 shrink-0">
          <CalendarDays size={22} />
        </span>
        <div>
          <h3 className={`${sectionTitleCls} text-foreground`}>التقويم التشغيلي</h3>
          <p className={metaCls}>{subtitle}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* View switch */}
        <div className="lux-tabs">
          {viewTabs.map((tab) => (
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
        {/* Navigation */}
        <div className="flex items-center gap-1">
          <button
            onClick={onPrev}
            className="size-8 grid place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            aria-label="السابق"
          >
            <Prev size={18} />
          </button>
          <span className="min-w-[10rem] text-center text-sm font-semibold text-foreground">{title}</span>
          <button
            onClick={onNext}
            className="size-8 grid place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            aria-label="التالي"
          >
            <Next size={18} />
          </button>
        </div>
        <button
          onClick={onToday}
          className={`px-3 py-1.5 rounded-lg ${buttonCls} text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer`}
        >
          اليوم
        </button>
      </div>
    </div>
  );
}

// ---- Category filter chips (All + built-ins + custom), with live counts ----
function FilterChips({
  filters, typeFilter, setTypeFilter, taskCategories, fmt,
}: {
  filters: { key: TypeFilter; label: string; count: number }[];
  typeFilter: TypeFilter;
  setTypeFilter: (t: TypeFilter) => void;
  taskCategories: TaskCategory[];
  fmt: Fmt;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {filters.map(({ key, label, count }) => {
        const active = typeFilter === key;
        const conf = key !== 'all' ? resolveTaskCategory(key, taskCategories) : null;
        return (
          <button
            key={key}
            type="button"
            onClick={() => setTypeFilter(key)}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 ${buttonCls} transition-all cursor-pointer ${
              active
                ? 'bg-primary text-primary-foreground shadow-soft'
                : 'border border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground'
            }`}
          >
            {conf ? (
              <span className={`size-2.5 rounded-full ${conf.dot}`} />
            ) : (
              <ListFilter size={15} />
            )}
            <span>{label}</span>
            <span className={`rounded-full px-1.5 py-0.5 ${badgeCls} ${active ? 'bg-primary-foreground/20' : 'bg-secondary text-muted-foreground'}`}>
              {fmt.number(count)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---- Event chip (shared by month cells, popover and untimed rail lanes) ----
function TaskEvent({
  dt, onSelect, taskCategories,
}: {
  dt: DayTask;
  onSelect: (id: string) => void;
  taskCategories: TaskCategory[];
}) {
  const fmt = useFormat();
  const { task, isRecurringInstance } = dt;
  const conf = resolveTaskCategory(task.type, taskCategories);
  const time = timeWindowLabel(task, fmt);
  const { done, active } = statusVisual(task.status);
  return (
    <button
      type="button"
      onClick={() => onSelect(task.id)}
      title={`${task.title}${time ? ` · ${time}` : ''} · ${taskStatusConfig[task.status].labelAr}`}
      className={`w-full text-start flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs leading-tight truncate cursor-pointer transition-all hover:-translate-y-px hover:shadow-soft ${conf.event} ${done ? 'opacity-60' : ''}`}
    >
      <span className={`size-1.5 rounded-full shrink-0 ${conf.dot} ${active ? 'animate-pulse' : ''}`} />
      {time && <span className="shrink-0 tabular-nums opacity-80">{time.split(' – ')[0]}</span>}
      <span className="truncate flex-1">{task.title}</span>
      {done && <Check size={11} className="shrink-0" />}
      {(isRecurringInstance || isRecurring(task)) && <Repeat size={10} className="shrink-0 opacity-70" />}
    </button>
  );
}

// ---- Month view: bordered date grid, day-popover for overflow, mobile agenda ----
function MonthView({
  anchorMs, today, tasksByDay, onSelect, unitLabelOf, taskCategories,
}: {
  anchorMs: number;
  today: number;
  tasksByDay: Map<number, DayTask[]>;
  onSelect: (id: string) => void;
  unitLabelOf: (unitId: string) => string;
  taskCategories: TaskCategory[];
}) {
  const fmt = useFormat();
  const d = new Date(anchorMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const cells = monthGrid(year, month);
  const gridStart = startOfWeek(Date.UTC(year, month, 1));

  const [popoverDayMs, setPopoverDayMs] = useState<number | null>(null);
  const [selectedDayMs, setSelectedDayMs] = useState<number | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Reset transient UI state when the visible month changes — adjusted during
  // render (React's recommended pattern for state that tracks a prop) rather
  // than in an effect, so it doesn't cause an extra committed render.
  const [prevAnchorMs, setPrevAnchorMs] = useState(anchorMs);
  if (anchorMs !== prevAnchorMs) {
    setPrevAnchorMs(anchorMs);
    setSelectedDayMs(null);
    setPopoverDayMs(null);
  }

  // Close the day-popover on outside click / Escape.
  useEffect(() => {
    if (popoverDayMs === null) return;
    const onPointerDown = (e: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) setPopoverDayMs(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverDayMs(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [popoverDayMs]);

  const activeDayMs = selectedDayMs ?? today;
  const activeDayTasks = tasksByDay.get(activeDayMs) ?? [];

  return (
    <div>
      <div className="rounded-xl border border-border bg-card">
        <div className="grid grid-cols-7 border-b border-border bg-muted/40 rounded-t-xl">
          {AR_WEEKDAYS_SHORT.map((w) => (
            <div key={w} className="py-2 text-center text-xs font-semibold text-muted-foreground">{w}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((cellMs, idx) => {
            const ms = cellMs ?? gridStart + idx * DAY_MS;
            const isOutside = cellMs === null;
            const dayTasks = tasksByDay.get(ms) ?? [];
            const isToday = ms === today;
            const weekday = new Date(ms).getUTCDay();
            const isWeekend = weekday === 5 || weekday === 6;
            return (
              <DayCell
                key={idx}
                ms={ms}
                idx={idx}
                cellsLength={cells.length}
                isToday={isToday}
                isWeekend={isWeekend}
                isOutside={isOutside}
                dayTasks={dayTasks}
                onSelect={onSelect}
                taskCategories={taskCategories}
                fmt={fmt}
                popoverOpen={popoverDayMs === ms}
                onOpenPopover={() => setPopoverDayMs(ms)}
                onClosePopover={() => setPopoverDayMs(null)}
                popoverRef={popoverDayMs === ms ? popoverRef : undefined}
                isSelected={selectedDayMs === ms}
                onSelectMobile={() => setSelectedDayMs(ms)}
              />
            );
          })}
        </div>
      </div>

      {/* Mobile: tap-a-day agenda panel (replaces the cramped 7-col chip grid) */}
      <div className="sm:hidden mt-3 rounded-xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/40">
          <p className="text-sm font-semibold text-foreground">
            {AR_WEEKDAYS[new Date(activeDayMs).getUTCDay()]} {fmt.number(new Date(activeDayMs).getUTCDate())}
          </p>
          <p className={`${metaCls} mt-0.5`}>{fmt.number(activeDayTasks.length)} مهمة تشغيلية</p>
        </div>
        {activeDayTasks.length === 0 ? (
          <p className="text-sm text-muted-foreground/60 text-center py-6">لا توجد مهام في هذا اليوم</p>
        ) : (
          <div className="divide-y divide-border">
            {activeDayTasks.map((dt, i) => (
              <AgendaRow key={`${dt.task.id}-${i}`} dt={dt} onSelect={onSelect} unitLabelOf={unitLabelOf} taskCategories={taskCategories} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---- A single month-grid day cell: number badge, chips/dots, +N popover ----
function DayCell({
  ms, idx, cellsLength, isToday, isWeekend, isOutside, dayTasks, onSelect, taskCategories, fmt,
  popoverOpen, onOpenPopover, onClosePopover, popoverRef, isSelected, onSelectMobile,
}: {
  ms: number;
  idx: number;
  cellsLength: number;
  isToday: boolean;
  isWeekend: boolean;
  isOutside: boolean;
  dayTasks: DayTask[];
  onSelect: (id: string) => void;
  taskCategories: TaskCategory[];
  fmt: Fmt;
  popoverOpen: boolean;
  onOpenPopover: () => void;
  onClosePopover: () => void;
  popoverRef: React.RefObject<HTMLDivElement | null> | undefined;
  isSelected: boolean;
  onSelectMobile: () => void;
}) {
  const isLastRow = idx >= cellsLength - 7;
  const isRowStart = idx % 7 === 0;
  const nearEnd = idx % 7 >= 5;
  const dayNum = new Date(ms).getUTCDate();
  const overflowCount = dayTasks.length - 3;

  return (
    <div
      className={`relative min-h-14 sm:min-h-[7.5rem] p-1.5 flex flex-col gap-1 border-border transition-colors hover:bg-accent/25
        ${!isLastRow ? 'border-b' : ''} ${!isRowStart ? 'border-s' : ''}
        ${isOutside ? 'bg-muted/30' : isWeekend ? 'bg-muted/20' : ''}
        ${isSelected ? 'ring-1 ring-primary/40 ring-inset sm:ring-0' : ''}`}
    >
      {/* Mobile tap target — selects this day for the agenda panel below. */}
      <button
        type="button"
        onClick={onSelectMobile}
        aria-label={`عرض مهام يوم ${fmt.number(dayNum)}`}
        className="absolute inset-0 sm:hidden"
      />

      <div className="flex items-center justify-between">
        <span
          className={`size-6 rounded-full grid place-items-center text-xs font-semibold ${
            isToday ? 'bg-primary text-primary-foreground shadow-soft'
            : isOutside ? 'text-muted-foreground/50' : 'text-foreground/80'
          }`}
        >
          {fmt.number(dayNum)}
        </span>
        {dayTasks.length > 0 && <span className="text-xs text-muted-foreground">{fmt.number(dayTasks.length)}</span>}
      </div>

      {/* Mobile: category dots only — full chips would be unreadable this narrow. */}
      {dayTasks.length > 0 && (
        <div className="flex sm:hidden gap-0.5 justify-center flex-wrap mt-auto pb-0.5">
          {dayTasks.slice(0, 4).map((dt, i) => {
            const conf = resolveTaskCategory(dt.task.type, taskCategories);
            return <span key={i} className={`size-1.5 rounded-full ${conf.dot}`} />;
          })}
        </div>
      )}

      {/* Desktop: real event chips, capped at 3 + popover for the rest. */}
      <div className={`hidden sm:flex sm:flex-col sm:gap-1 ${isOutside ? 'opacity-60' : ''}`}>
        {dayTasks.slice(0, 3).map((dt, i) => (
          <TaskEvent key={`${dt.task.id}-${i}`} dt={dt} onSelect={onSelect} taskCategories={taskCategories} />
        ))}
        {overflowCount > 0 && (
          <button
            type="button"
            onClick={onOpenPopover}
            className="w-full text-start px-1.5 text-xs font-medium text-muted-foreground hover:text-primary transition-colors cursor-pointer"
          >
            +{fmt.number(overflowCount)} أخرى
          </button>
        )}
      </div>

      {popoverOpen && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`مهام يوم ${fmt.number(dayNum)}`}
          className={`hidden sm:block absolute z-30 w-64 max-w-[80vw] rounded-xl border border-border bg-card shadow-lifted p-2
            ${isLastRow ? 'bottom-full mb-1' : 'top-full mt-1'}
            ${nearEnd ? 'end-0 start-auto' : 'start-0'}`}
        >
          <div className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-border">
            <span className="text-xs font-semibold text-foreground">
              {AR_WEEKDAYS[new Date(ms).getUTCDay()]} {fmt.number(dayNum)}
            </span>
            <button type="button" onClick={onClosePopover} className="text-muted-foreground hover:text-foreground cursor-pointer" aria-label="إغلاق">
              <X size={14} />
            </button>
          </div>
          <div className="flex flex-col gap-1 max-h-64 overflow-y-auto">
            {dayTasks.map((dt, i) => (
              <TaskEvent
                key={`${dt.task.id}-${i}`}
                dt={dt}
                onSelect={(id) => { onSelect(id); onClosePopover(); }}
                taskCategories={taskCategories}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Week/Day view: shared time rail (tasks positioned by hour) ----
function TimeRailView({
  variant, days, today, tasksByDay, onSelect, unitLabelOf, taskCategories,
}: {
  variant: 'week' | 'day';
  days: number[];
  today: number;
  tasksByDay: Map<number, DayTask[]>;
  onSelect: (id: string) => void;
  unitLabelOf: (unitId: string) => string;
  taskCategories: TaskCategory[];
}) {
  const fmt = useFormat();
  const isDay = variant === 'day';
  const [expandedUntimed, setExpandedUntimed] = useState<Set<number>>(new Set());

  // Split each day's tasks into timed (positioned on the rail) vs untimed
  // (own lane above it), and derive the rail's hour range — a fixed 7–21
  // base, clamp-extended if a visible task falls outside it.
  const perDay = useMemo(() => {
    const out = days.map((ms) => {
      const all = tasksByDay.get(ms) ?? [];
      const timed: TimedDayTask[] = [];
      const untimed: DayTask[] = [];
      for (const dt of all) {
        const s = dt.task.startTime ? new Date(dt.task.startTime) : null;
        if (!s || Number.isNaN(s.getTime())) {
          untimed.push(dt);
          continue;
        }
        const startHour = s.getHours() + s.getMinutes() / 60;
        const e = dt.task.endTime ? new Date(dt.task.endTime) : null;
        const endHour = e && !Number.isNaN(e.getTime())
          ? Math.max(e.getHours() + e.getMinutes() / 60, startHour + 0.5)
          : startHour + 1;
        timed.push({ ...dt, startHour, endHour });
      }
      return { ms, timed, untimed };
    });
    // Fixed 7–21 base range, clamp-extended by any visible timed task that
    // falls outside it (computed immutably — no reassigned outer variables).
    const allTimed = out.flatMap((d) => d.timed);
    const minHour = Math.min(7, ...allTimed.map((t) => Math.floor(t.startHour)));
    const maxHour = Math.max(21, ...allTimed.map((t) => Math.ceil(t.endHour)));
    return { days: out, minHour, maxHour };
  }, [days, tasksByDay]);

  const hours = Array.from({ length: perDay.maxHour - perDay.minHour + 1 }, (_, i) => perDay.minHour + i);
  const HOUR_REM = 3;
  const gridColsCls = isDay ? 'grid-cols-[2.75rem_1fr] sm:grid-cols-[3.5rem_1fr]' : 'grid-cols-[3.5rem_repeat(7,1fr)]';

  return (
    <div>
      <div className={`rounded-xl border border-border bg-card overflow-hidden ${isDay ? '' : 'hidden sm:block'}`}>
        {/* Day/date headers */}
        <div className={`grid ${gridColsCls} border-b border-border bg-muted/40`}>
          <div />
          {perDay.days.map(({ ms }) => {
            const isToday = ms === today;
            const d = new Date(ms);
            return (
              <div key={ms} className="flex flex-col items-center gap-1 py-2">
                <span className="text-xs font-semibold text-muted-foreground">{AR_WEEKDAYS_SHORT[d.getUTCDay()]}</span>
                <span
                  className={`size-6 rounded-full grid place-items-center text-xs font-semibold ${
                    isToday ? 'bg-primary text-primary-foreground shadow-soft' : 'text-foreground/80'
                  }`}
                >
                  {fmt.number(d.getUTCDate())}
                </span>
              </div>
            );
          })}
        </div>

        {/* Untimed lane */}
        <div className={`grid ${gridColsCls} border-b border-border bg-muted/20`}>
          <div className="flex items-start justify-center pt-1.5">
            <span className="text-xs text-muted-foreground">بدون وقت</span>
          </div>
          {perDay.days.map(({ ms, untimed }) => {
            const expanded = isDay || expandedUntimed.has(ms);
            const shown = expanded ? untimed : untimed.slice(0, 2);
            const rest = untimed.length - shown.length;
            return (
              <div key={ms} className="p-1 flex flex-col gap-1 min-h-10">
                {shown.map((dt, i) => (
                  <TaskEvent key={`${dt.task.id}-${i}`} dt={dt} onSelect={onSelect} taskCategories={taskCategories} />
                ))}
                {rest > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedUntimed((prev) => new Set(prev).add(ms))}
                    className="text-xs text-muted-foreground hover:text-primary transition-colors px-1 text-start cursor-pointer"
                  >
                    +{fmt.number(rest)} أخرى
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Hour rail */}
        <div className={`grid ${gridColsCls}`}>
          <div className="flex flex-col">
            {hours.map((h) => (
              <div key={h} className="h-12 border-b border-border/60 last:border-b-0 flex items-start justify-center sm:justify-end sm:pe-2">
                <span className="text-xs text-muted-foreground tabular-nums -translate-y-2">{hourLabel(h, fmt)}</span>
              </div>
            ))}
          </div>
          {perDay.days.map(({ ms, timed }) => {
            const packed = packLanes(timed);
            const isToday = ms === today;
            return (
              <div
                key={ms}
                className={`relative border-s border-border ${isToday ? 'bg-primary/5' : ''}`}
                style={{ height: `${hours.length * HOUR_REM}rem` }}
              >
                {hours.map((h, i) => (
                  <div key={h} className="absolute inset-x-0 border-b border-border/60" style={{ top: `${i * HOUR_REM}rem` }} />
                ))}
                {packed.map((it, i) => {
                  const conf = resolveTaskCategory(it.task.type, taskCategories);
                  const { done, active } = statusVisual(it.task.status);
                  const widthPct = 100 / it.laneCount;
                  return (
                    <button
                      key={`${it.task.id}-${i}`}
                      type="button"
                      onClick={() => onSelect(it.task.id)}
                      title={`${it.task.title} · ${timeWindowLabel(it.task, fmt)} · ${taskStatusConfig[it.task.status].labelAr}`}
                      style={{
                        top: `${(it.startHour - perDay.minHour) * HOUR_REM}rem`,
                        height: `${Math.max(2.5, (it.endHour - it.startHour) * HOUR_REM)}rem`,
                        insetInlineStart: `${it.lane * widthPct}%`,
                        width: `calc(${widthPct}% - 2px)`,
                      }}
                      className={`absolute rounded-md px-1.5 py-1 text-xs leading-tight overflow-hidden text-start cursor-pointer transition-all hover:-translate-y-px hover:shadow-soft ${conf.event} ${done ? 'opacity-60' : ''}`}
                    >
                      <span className="flex items-center gap-1">
                        <span className={`size-1.5 rounded-full shrink-0 ${conf.dot} ${active ? 'animate-pulse' : ''}`} />
                        <span className="font-semibold truncate">{it.task.title}</span>
                        {done && <Check size={11} className="shrink-0" />}
                      </span>
                      <span className="block opacity-80 truncate">
                        {timeWindowLabel(it.task, fmt)} · {unitLabelOf(it.task.unitId)}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile fallback for week: an hour rail is unreadable at phone widths,
          so each day collapses to its own agenda list instead (day view keeps
          the rail above — one column fits fine on a phone). */}
      {variant === 'week' && (
        <div className="sm:hidden flex flex-col gap-3">
          {perDay.days.map(({ ms }) => {
            const isToday = ms === today;
            const d = new Date(ms);
            const dayTasks = tasksByDay.get(ms) ?? [];
            return (
              <div key={ms} className="rounded-xl border border-border bg-card overflow-hidden">
                <div className={`px-4 py-2.5 border-b border-border ${isToday ? 'bg-primary/10' : 'bg-muted/40'}`}>
                  <p className="text-sm font-semibold text-foreground">
                    {AR_WEEKDAYS[d.getUTCDay()]} {fmt.number(d.getUTCDate())}
                  </p>
                </div>
                {dayTasks.length === 0 ? (
                  <p className="text-xs text-muted-foreground/50 text-center py-4">لا توجد مهام</p>
                ) : (
                  <div className="divide-y divide-border">
                    {dayTasks.map((dt, i) => (
                      <AgendaRow key={`${dt.task.id}-${i}`} dt={dt} onSelect={onSelect} unitLabelOf={unitLabelOf} taskCategories={taskCategories} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- Agenda row: the day-view task row, reused by the mobile week/month agendas ----
function AgendaRow({
  dt, onSelect, unitLabelOf, taskCategories,
}: {
  dt: DayTask;
  onSelect: (id: string) => void;
  unitLabelOf: (unitId: string) => string;
  taskCategories: TaskCategory[];
}) {
  const fmt = useFormat();
  const { task, isRecurringInstance } = dt;
  const conf = resolveTaskCategory(task.type, taskCategories);
  const st = taskStatusConfig[task.status];
  const time = timeWindowLabel(task, fmt);
  const recLabel = recurrenceLabelAr(task.recurrence);
  const { done, active } = statusVisual(task.status);
  return (
    <button
      type="button"
      onClick={() => onSelect(task.id)}
      className={`w-full text-start flex items-center gap-3 px-4 py-3 hover:bg-accent/20 transition-colors cursor-pointer ${done ? 'opacity-60' : ''}`}
    >
      <span className={`size-2.5 rounded-full shrink-0 ${conf.dot} ${active ? 'animate-pulse' : ''}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground truncate flex items-center gap-1.5">
          {task.title}
          {done && <Check size={13} className="shrink-0" />}
          {(isRecurringInstance || recLabel) && (
            <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
              <Repeat size={11} />
              {recLabel}
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground truncate">{unitLabelOf(task.unitId)}</p>
      </div>
      {time && (
        <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted-foreground shrink-0 tabular-nums">
          <Clock size={12} />
          {time}
        </span>
      )}
      <span className={`px-2 py-0.5 rounded-full shrink-0 ${badgeCls} ${conf.bg} ${conf.text}`}>{conf.labelAr}</span>
      <span className={`px-2 py-0.5 rounded-full shrink-0 ${badgeCls} ${st.bg} ${st.color}`}>{st.labelAr}</span>
    </button>
  );
}
