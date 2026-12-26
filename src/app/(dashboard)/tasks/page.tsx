'use client';

import { Suspense, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import RouteGuard from '@/components/layout/RouteGuard';
import { Plus, Tags, ClipboardList, X, Wrench, Link2, Trash2 } from 'lucide-react';
import { useAppStore } from '@/store';
import { Task, TaskAuditEntry, ChecklistItem, MaintenanceFaultType, TaskPriority, TaskType } from '@/types';
import {
  canPerformTransition,
  canCreateTasks,
  canDistribute,
  transitionTarget,
  buildAuditEntry,
  TaskTransition,
} from '@/lib/task-permissions';
import {
  BoardColumnKey,
  TaskFilters,
  TaskSortKey,
  TaskViewMode,
  KpiKey,
  DEFAULT_TASK_FILTERS,
  decorateTasks,
  applyFilters,
  sortTasks,
  kpiCounts,
} from '@/lib/tasks/derive';
import TaskDetailsDrawer from '@/components/tasks/TaskDetailsDrawer';
import CompleteTaskDialog, { CompletePayload } from '@/components/tasks/CompleteTaskDialog';
import StartTaskDialog from '@/components/tasks/StartTaskDialog';
import RejectDialog from '@/components/tasks/RejectDialog';
import NoteDialog from '@/components/tasks/NoteDialog';
import DistributeTaskModal from '@/components/tasks/DistributeTaskModal';
import AssignTaskModal from '@/components/tasks/AssignTaskModal';
import TaskKanban, { TaskBoardCaps, TaskBoardHandlers } from '@/components/tasks/TaskKanban';
import TaskListView from '@/components/tasks/TaskListView';
import TaskTable from '@/components/tasks/TaskTable';
import TaskSummaryCards from '@/components/tasks/TaskSummaryCards';
import TaskToolbar from '@/components/tasks/TaskToolbar';
import TaskSkeleton from '@/components/tasks/TaskSkeleton';
import TasksEmptyState from '@/components/tasks/TasksEmptyState';
import TaskToastHost from '@/components/tasks/TaskToastHost';
import { taskButtonCls, taskButtonOutlineCls } from '@/components/tasks/task-ui';
import {
  pageTitleSmCls,
  pageSubtitleCls,
  modalTitleCls,
  labelCls,
  buttonCls,
} from '@/components/ui/typography';
import { resolveTaskCategory, TASK_CATEGORY_COLORS, TASK_CATEGORY_PALETTE } from '@/lib/config';
import { FAULT_TYPES, FAULT_TYPE_KEYS } from '@/lib/tasks/fault-types';
import { useApprovedExecutorCompanyIds } from '@/lib/data/useApprovedExecutorCompanyIds';
import { useWorkerLocale } from '@/lib/i18n/useWorkerLocale';
import { useFormat } from '@/lib/time/useFormat';
import { confirmDialog } from '@/components/ui/confirm';

// How many cards are shown per board column before "عرض المزيد" reveals more.
const CARDS_PER_COLUMN_STEP = 8;
const VIEW_STORAGE_KEY = 'viora_tasks_view';

/* "Are we mounted on the client?" — false during SSR and the first client
   render, true afterwards. Lets the saved view mode be read without a
   hydration mismatch or a setState-in-effect (same idiom as
   MarketingShell.tsx's useMounted/hasPersistedUser). */
const emptySubscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(emptySubscribe, () => true, () => false);
}

function readPersistedView(): TaskViewMode | null {
  try {
    const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return saved === 'board' || saved === 'list' || saved === 'table' ? saved : null;
  } catch {
    return null;
  }
}

function TasksPageContent() {
  const { tasks, units, properties, users, taskCategories, addTask, updateTask, updateTaskWithAudit, updateUnitStatus, deleteTask, currentUser, hydrated } = useAppStore();
  const { t, dir } = useWorkerLocale();
  const fmt = useFormat();
  // Operator's own APPROVED CompanyPartnership executor companies, per type —
  // feeds AssignTaskModal below (always maintenance-only, see its own doc
  // comment); /tasks/new fetches its own copy separately for its picker.
  const approvedByType = useApprovedExecutorCompanyIds();
  // Deleting a task is an admin-only destructive action (workflow transitions
  // remain governed by task-permissions for other roles).
  const canDeleteTasks = currentUser?.role === 'admin';
  const isAdmin = currentUser?.role === 'admin';
  const handleDeleteTask = async (task: Task) => {
    const ok = await confirmDialog({
      title: 'حذف المهمة؟',
      subject: task.title,
      message: 'ستُحذف المهمة وسجل حركتها نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف المهمة',
      tone: 'destructive',
    });
    if (ok) deleteTask(task.id);
  };
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  // `?type=` preselects the type filter. This is how the retired /maintenance
  // dashboard survives as a deep link: its redirect stub — and every
  // notification row already stored with actionUrl '/maintenance' — lands here
  // as /tasks?type=maintenance, i.e. this workspace pre-filtered to صيانة.
  const searchParams = useSearchParams();
  const initialType = searchParams.get('type');
  const [filters, setFilters] = useState<TaskFilters>(() =>
    initialType === 'cleaning' || initialType === 'maintenance'
      ? { ...DEFAULT_TASK_FILTERS, type: initialType as TaskType }
      : DEFAULT_TASK_FILTERS,
  );
  const [sort, setSort] = useState<TaskSortKey>('due');
  // `userView` is null until the user explicitly picks a view THIS session —
  // until then, the effective view below falls back to the persisted choice
  // (read only once mounted, so server and first client render still agree).
  const [userView, setUserView] = useState<TaskViewMode | null>(null);
  const mounted = useMounted();
  const view: TaskViewMode = userView ?? (mounted ? readPersistedView() : null) ?? 'board';
  const handleViewChange = (next: TaskViewMode) => {
    setUserView(next);
    try { window.localStorage.setItem(VIEW_STORAGE_KEY, next); } catch { /* ignore */ }
  };
  // How many cards are shown per board column before "عرض المزيد" reveals more
  // — the 3-column board has no natural page boundary like a flat list.
  const [visibleCounts, setVisibleCounts] = useState<Record<BoardColumnKey, number>>({
    pending: CARDS_PER_COLUMN_STEP,
    in_progress: CARDS_PER_COLUMN_STEP,
    completed: CARDS_PER_COLUMN_STEP,
  });
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);
  const [startTask, setStartTask] = useState<Task | null>(null);
  const [completeTask, setCompleteTask] = useState<Task | null>(null);
  const [rejectTask, setRejectTask] = useState<Task | null>(null);
  // The task a supervisor is handing down to one of their workers.
  const [distributeTask, setDistributeTask] = useState<Task | null>(null);
  // An unassigned MAINTENANCE task admin/operator is handing to a supervisor
  // (the first hop) — opened from the row's "إسناد المهمة" action.
  const [assignTask, setAssignTask] = useState<Task | null>(null);
  // The task a free-form supervisor note is being added to.
  const [noteTask, setNoteTask] = useState<Task | null>(null);
  // The operational task a maintenance report is being spawned from (Phase 1g).
  const [reportMaintenanceFor, setReportMaintenanceFor] = useState<Task | null>(null);

  const canCreate = canCreateTasks(currentUser);
  // Managers (admin/operator/supervisors) may spawn a maintenance report from
  // an operational task; workers cannot.
  const canReportMaintenance = canCreate;
  // Managers (admin/operator/supervisors) may attach free-form notes to tasks.
  const canAddNote = canCreate;

  // A cleaning/maintenance supervisor should only see the tasks they are tied
  // to. Other roles keep their full, already tenant-scoped view. This mirrors
  // the server-side `taskWhere` restriction so the client log view never shows
  // more than the API would return.
  const isSupervisor =
    currentUser?.role === 'cleaning_supervisor' ||
    currentUser?.role === 'maintenance_supervisor';

  // Visibility scope for a maintenance technician (maintenance_worker), moved
  // here verbatim when the dedicated /maintenance dashboard was merged into
  // this workspace. The API already scopes rows via taskWhere
  // ({ OR: [{ assigneeCompanyId }, { assignedTo }] }), so the technician
  // RECEIVES both their personal tickets AND every ticket routed to their
  // company. On the board we want the technician to:
  //   1. always see tickets ASSIGNED TO THEM (their work / logs), and
  //   2. see UNASSIGNED tickets routed to their company so they can "pick up"
  //      new work (this is what the new-task notification points at),
  // while still HIDING tickets already assigned to a *sibling* technician.
  //
  // NOTE: a task carries two company fields — `assigneeCompanyId` (the executing
  // crew company set by the API) and `assignedCompany` (legacy/mock field). We
  // accept either match against the technician's own company so mock and
  // API-sourced tasks behave identically.
  const isTechnicianScope = currentUser?.role === 'maintenance_worker';

  // A maintenance crew's whole workload is maintenance, so this page keeps the
  // heading of the /maintenance dashboard it replaced — same reasoning as the
  // nav relabel in routeLabel(). Everyone else reads it as the operational
  // task workspace it has always been.
  const isMaintenanceCrew =
    currentUser?.role === 'maintenance_worker' || currentUser?.role === 'maintenance_supervisor';

  const isVisibleToTechnician = (task: Task): boolean => {
    if (!isTechnicianScope) return true; // managers/admin see everything
    // (1) my own assignment — always visible.
    if (task.assignedTo === currentUser?.id) return true;
    // (2) unassigned ticket routed to my company — pickable.
    const myCompany = currentUser?.companyId;
    const routedToMyCompany =
      !!myCompany && (task.assigneeCompanyId === myCompany || task.assignedCompany === myCompany);
    return !task.assignedTo && routedToMyCompany;
    // else: assigned to a different technician -> hidden.
  };

  // Scoped tasks — tenant/owner scope WITHOUT any of the toolbar's filters
  // (type included — it's now one of `filters`). Used as the base every
  // downstream step (decoration, KPI counts, the 3 views) narrows further, so
  // the numbers always agree with what's rendered below them.
  const scopedTasks = useMemo(
    () =>
      tasks.filter((task) => {
        if (!isVisibleToTechnician(task)) return false;
        if (!isSupervisor) return true;
        // A supervisor's log covers the tasks they hold, created, or approved —
        // plus anything they distributed to a worker (the audit clause), which is
        // what keeps a handed-down task visible so they can still approve it.
        return (
          task.assignedTo === currentUser?.id ||
          task.createdBy === currentUser?.id ||
          task.approvedBy === currentUser?.id ||
          (task.auditLog ?? []).some((a) => a.action === 'assign' && a.actorId === currentUser?.id)
        );
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, isTechnicianScope, isSupervisor, currentUser?.id, currentUser?.companyId],
  );

  const todayISO = fmt.today();

  const decorated = useMemo(
    () => decorateTasks(scopedTasks, units, properties, users, todayISO),
    [scopedTasks, units, properties, users, todayISO],
  );

  // KPI counts respect every filter EXCEPT status/overdue (so the cards always
  // sum to what the views below list once a status/overdue filter narrows it).
  const kpiBaseRows = useMemo(
    () => applyFilters(decorated, { ...filters, status: 'all', overdueOnly: false }, todayISO),
    [decorated, filters, todayISO],
  );
  const counts = useMemo(() => kpiCounts(kpiBaseRows), [kpiBaseRows]);

  const visibleRows = useMemo(
    () => sortTasks(applyFilters(decorated, filters, todayISO), sort),
    [decorated, filters, sort, todayISO],
  );

  const activeKpi: KpiKey | null = filters.overdueOnly
    ? 'overdue'
    : filters.status === 'pending'
    ? 'open'
    : filters.status === 'in_progress'
    ? 'in_progress'
    : filters.status === 'completed'
    ? 'done'
    : null;

  const handleKpiSelect = (key: KpiKey | null) => {
    if (key === null || key === 'total') {
      setFilters((f) => ({ ...f, status: 'all', overdueOnly: false }));
      return;
    }
    if (key === 'overdue') {
      setFilters((f) => ({ ...f, overdueOnly: true }));
      return;
    }
    const colMap: Record<'open' | 'in_progress' | 'done', BoardColumnKey> = {
      open: 'pending',
      in_progress: 'in_progress',
      done: 'completed',
    };
    setFilters((f) => ({ ...f, status: colMap[key], overdueOnly: false }));
  };

  const assigneeOptions = useMemo(() => {
    const ids = new Set(scopedTasks.map((task) => task.assignedTo).filter(Boolean) as string[]);
    return users
      .filter((u) => ids.has(u.id))
      .map((u) => ({ value: u.id, label: u.companyName ?? u.name }));
  }, [scopedTasks, users]);

  const getUnitInfo = (unitId: string) => {
    const unit = units.find(u => u.id === unitId);
    const property = unit ? properties.find(p => p.id === unit.propertyId) : null;
    return { unit, property };
  };

  // Create a maintenance task linked back to `source` (the operational task
  // where the fault was noticed). Reuses addTask + an audit trail seed.
  const createLinkedMaintenance = (
    source: Task,
    payload: { title: string; description: string; faultType: MaintenanceFaultType; priority: TaskPriority },
  ) => {
    const auditLog: TaskAuditEntry[] = [];
    if (currentUser) auditLog.push(buildAuditEntry(currentUser, 'created', 'new'));
    const newTask: Task = {
      id: `t${Date.now()}`,
      type: 'maintenance',
      unitId: source.unitId,
      propertyId: source.propertyId,
      relatedTaskId: source.id,
      status: 'new',
      priority: payload.priority,
      title: payload.title,
      description: payload.description,
      faultType: payload.faultType,
      scheduledDate: new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString().split('T')[0],
      createdBy: currentUser?.id ?? 'u1',
      auditLog,
    };
    addTask(newTask);
    setReportMaintenanceFor(null);
  };

  /**
   * Apply a lifecycle transition to a task ONLY after re-checking the current
   * user's permission. The UI also guards this, but we double-check here so the
   * state can never be mutated by a disallowed action.
   */
  const handleTransition = (
    task: Task,
    transition: TaskTransition,
    note?: string,
    extra?: Partial<Task>,
  ) => {
    const permission = canPerformTransition(currentUser, task, transition);
    if (!permission.allowed || !currentUser) return;

    const newStatus = transitionTarget[transition];
    const updates: Partial<Task> = { status: newStatus, ...extra };
    const today = new Date().toISOString().split('T')[0];

    if (transition === 'complete') {
      updates.completedAt = today;
    }
    if (transition === 'approve') {
      updates.approvedAt = today;
      updates.approvedBy = currentUser.id; // real approver, not a hard-coded id
      updateUnitStatus(task.unitId, 'available');
    }
    if (transition === 'reject') {
      // Send back to the worker for rework; clear the prior completion stamp.
      updates.completedAt = undefined;
    }

    // Record an immutable audit entry alongside the data change.
    const entry = buildAuditEntry(currentUser, transition, newStatus, task.status, note);
    updateTaskWithAudit(task.id, updates, entry);
  };

  /**
   * The forward action — but some transitions open a dialog first so the worker
   * can attach the mandatory proof photos:
   *   • "start"    → arrival ("before") photo
   *   • "complete" → completion ("after") photo
   * and "reject" opens a reason dialog.
   */
  /** True when the task has checklist items that are not all ticked yet. */
  const hasIncompleteChecklist = (task: Task) => {
    const list = task.checklist ?? [];
    return list.length > 0 && list.some((c) => !c.done);
  };

  const handleForward = (task: Task, transition: TaskTransition) => {
    if (transition === 'assign' && task.type === 'maintenance') {
      // Maintenance's first hop (new → assigned) needs an actual supervisor
      // picker, not a blind status flip — see AssignTaskModal / confirmAssign
      // below. Cleaning/other types keep the direct transition unchanged.
      setAssignTask(task);
      return;
    }
    if (transition === 'start') {
      setStartTask(task);
      return;
    }
    if (transition === 'complete') {
      // Quality gate: every checklist item must be ticked before completing.
      // Open the details drawer so the worker can finish ticking the list.
      if (hasIncompleteChecklist(task)) {
        setDrawerTaskId(task.id);
        return;
      }
      setCompleteTask(task);
      return;
    }
    handleTransition(task, transition);
  };

  /**
   * Hand a still-unassigned MAINTENANCE task to a supervisor (the first hop).
   * Only reachable by admin/operator — the row action itself is gated by
   * canPerformTransition, and this is re-checked here.
   */
  const confirmAssign = (supervisorId: string) => {
    if (!assignTask || !currentUser) return;
    if (!canPerformTransition(currentUser, assignTask, 'assign').allowed) return;
    const supervisor = users.find((u) => u.id === supervisorId);
    handleTransition(
      assignTask,
      'assign',
      supervisor ? `تم إسناد المهمة إلى ${supervisor.companyName ?? supervisor.name}` : undefined,
      { assignedTo: supervisorId },
    );
    setAssignTask(null);
  };

  /**
   * Toggle a single checklist item on a task. Only the assigned worker may do
   * this (the drawer also enforces it); persisted via the write-through store.
   */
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

  const confirmStart = (photoBefore: string[]) => {
    if (!startTask) return;
    handleTransition(startTask, 'start', undefined, { photoBefore });
    setStartTask(null);
  };

  const confirmComplete = (payload: CompletePayload) => {
    if (!completeTask) return;
    handleTransition(completeTask, 'complete', payload.technicianNotes, {
      photoAfter: payload.photoAfter,
      technicianNotes: payload.technicianNotes,
      faultType: payload.faultType,
      spareParts: payload.spareParts,
      cost: payload.cost,
    });
    setCompleteTask(null);
  };

  const confirmReject = (reason: string) => {
    if (!rejectTask) return;
    handleTransition(rejectTask, 'reject', reason);
    setRejectTask(null);
  };

  /**
   * Hand a task the supervisor holds down to one of their workers. The status
   * stays `assigned` — only the assignee moves — and a second `assign` audit
   * entry records who distributed it to whom.
   */
  const confirmDistribute = (workerId: string) => {
    if (!distributeTask || !currentUser) return;
    if (!canDistribute(currentUser, distributeTask).allowed) return;
    const worker = users.find((u) => u.id === workerId);
    const entry = buildAuditEntry(
      currentUser,
      'assign',
      'assigned',
      distributeTask.status,
      worker ? `تم توزيع المهمة على ${worker.name}` : undefined,
    );
    updateTaskWithAudit(distributeTask.id, { assignedTo: workerId }, entry);
    setDistributeTask(null);
  };

  /**
   * Append a free-form note to a task's audit trail WITHOUT changing its
   * status. The note is also mirrored onto the persisted `task.notes` field so
   * it can be surfaced in the task details view. Manager/supervisor only.
   */
  const handleAddNote = (task: Task, note: string) => {
    const trimmed = note.trim();
    if (!currentUser || !trimmed) return;
    // Reuse the existing audit machinery; the status stays the same on both
    // sides of the entry, and the note is stored on the entry + the task.
    const entry = buildAuditEntry(currentUser, 'note', task.status, task.status, trimmed);
    updateTaskWithAudit(task.id, { notes: trimmed }, entry);
  };

  const confirmNote = (note: string) => {
    if (!noteTask) return;
    handleAddNote(noteTask, note);
    setNoteTask(null);
  };

  const caps: TaskBoardCaps = { canDeleteTasks, canAddNote, canReportMaintenance };
  const handlers: TaskBoardHandlers = {
    openDetail: (taskId) => setDrawerTaskId(taskId),
    forward: handleForward,
    reject: (task) => setRejectTask(task),
    distribute: (task) => setDistributeTask(task),
    addNote: (task) => setNoteTask(task),
    reportMaintenance: (task) => setReportMaintenanceFor(task),
    delete: handleDeleteTask,
  };

  const typeOptions = taskCategories.map((c) => ({ key: c.key, labelAr: c.labelAr }));

  const drawerRow = drawerTaskId ? visibleRows.find((r) => r.task.id === drawerTaskId) ?? null : null;

  if (!hydrated) {
    return (
      <div dir={dir} className="tasks-theme -m-4 min-h-screen bg-background p-6 lg:-m-6">
        <TaskSkeleton />
      </div>
    );
  }

  return (
    // Negative margins cancel the dashboard shell's own content padding
    // (`p-4 lg:p-6` on its <main>, see (dashboard)/layout.tsx) so this
    // header can span edge-to-edge like the reference's own page header.
    <div dir={dir} className="tasks-theme -m-4 min-h-screen bg-background lg:-m-6">
      {/* Header — pixel-faithful port of the reference's own page header
          (design/Samples/Clean Sweep (1)/src/routes/index.tsx), with the
          admin/create actions added on the opposite side (the reference has
          none here since its create form is embedded lower on the same page,
          not a separate route). */}
      <header className="border-b bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              {isMaintenanceCrew ? <Wrench className="size-5" /> : <ClipboardList className="size-5" />}
            </div>
            <div>
              <h1 className={pageTitleSmCls}>{t(isMaintenanceCrew ? 'maint.title' : 'tasks.title')}</h1>
              <p className={pageSubtitleCls}>{t(isMaintenanceCrew ? 'maint.subtitle' : 'tasks.subtitle')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button onClick={() => setShowCategoriesModal(true)} className={taskButtonOutlineCls}>
                <Tags size={16} />
                <span>إدارة التصنيفات</span>
              </button>
            )}
            {canCreate && (
              <Link href="/tasks/new" className={taskButtonCls}>
                <Plus size={16} />
                <span>{t('tasks.new')}</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <TaskSummaryCards counts={counts} active={activeKpi} onSelect={handleKpiSelect} t={t} />

        <TaskToolbar
          filters={filters}
          onChange={setFilters}
          sort={sort}
          onSortChange={setSort}
          view={view}
          onViewChange={handleViewChange}
          assigneeOptions={assigneeOptions}
          typeOptions={typeOptions}
          t={t}
        />

        {decorated.length === 0 ? (
          <TasksEmptyState kind="noTasks" canCreate={canCreate} onClearFilters={() => setFilters(DEFAULT_TASK_FILTERS)} t={t} />
        ) : visibleRows.length === 0 ? (
          <TasksEmptyState kind="noMatches" canCreate={canCreate} onClearFilters={() => setFilters(DEFAULT_TASK_FILTERS)} t={t} />
        ) : view === 'board' ? (
          <TaskKanban
            rows={visibleRows}
            taskCategories={taskCategories}
            currentUser={currentUser}
            t={t}
            todayISO={todayISO}
            visibleCounts={visibleCounts}
            onShowMore={(col) => setVisibleCounts((v) => ({ ...v, [col]: v[col] + CARDS_PER_COLUMN_STEP }))}
            caps={caps}
            on={handlers}
          />
        ) : view === 'list' ? (
          <TaskListView rows={visibleRows} taskCategories={taskCategories} currentUser={currentUser} t={t} caps={caps} on={handlers} />
        ) : (
          <TaskTable rows={visibleRows} taskCategories={taskCategories} t={t} onOpenDetail={(taskId) => setDrawerTaskId(taskId)} />
        )}
      </main>

      {showCategoriesModal && <ManageCategoriesModal onClose={() => setShowCategoriesModal(false)} />}

      {/* Report-maintenance-from-task modal (Phase 1g) */}
      {reportMaintenanceFor && (
        <ReportMaintenanceModal
          sourceTask={reportMaintenanceFor}
          unitLabel={(() => {
            const { unit, property } = getUnitInfo(reportMaintenanceFor.unitId);
            return property ? `${property.nameAr} - وحدة ${unit?.unitNumber}` : `وحدة ${unit?.unitNumber ?? ''}`;
          })()}
          onClose={() => setReportMaintenanceFor(null)}
          onSubmit={(payload) => createLinkedMaintenance(reportMaintenanceFor, payload)}
        />
      )}

      {/* Unified task details drawer (info + checklist + photos + activity + actions) */}
      <TaskDetailsDrawer
        row={drawerRow}
        currentUser={currentUser}
        taskCategories={taskCategories}
        caps={caps}
        onClose={() => setDrawerTaskId(null)}
        onToggleChecklistItem={toggleChecklistItem}
        on={handlers}
      />

      {/* Start dialog (collects required arrival "before" photo) */}
      {startTask && (
        <StartTaskDialog
          task={startTask}
          onClose={() => setStartTask(null)}
          onConfirm={confirmStart}
        />
      )}

      {/* Complete dialog (collects required "after" photo) */}
      {completeTask && (
        <CompleteTaskDialog
          task={completeTask}
          onClose={() => setCompleteTask(null)}
          onConfirm={confirmComplete}
        />
      )}

      {/* Reject dialog (requires a reason) */}
      {rejectTask && (
        <RejectDialog
          task={rejectTask}
          onClose={() => setRejectTask(null)}
          onConfirm={confirmReject}
        />
      )}

      {/* Add-note dialog (free-form note, does not change status) */}
      {noteTask && (
        <NoteDialog
          task={noteTask}
          onClose={() => setNoteTask(null)}
          onConfirm={confirmNote}
        />
      )}

      {/* Distribute dialog — supervisor hands the task to one of their workers */}
      {distributeTask && (
        <DistributeTaskModal
          task={distributeTask}
          users={users}
          supervisorId={currentUser?.id}
          onClose={() => setDistributeTask(null)}
          onConfirm={confirmDistribute}
        />
      )}

      {/* Assign dialog — admin/operator hands an unassigned maintenance task to a supervisor */}
      {assignTask && (
        <AssignTaskModal
          task={assignTask}
          users={users}
          approvedExecutorCompanyIds={approvedByType.maintenance}
          onClose={() => setAssignTask(null)}
          onConfirm={confirmAssign}
        />
      )}

      <TaskToastHost />
    </div>
  );
}

/**
 * Page-level access gate. Previously this route had no RouteGuard at all — it
 * relied purely on the sidebar not offering the link — which became a real gap
 * once /maintenance was merged in here and maintenance crews started landing
 * on this page. The Suspense boundary is required because the content reads
 * the URL query string (?type=) via useSearchParams.
 */
export default function TasksPage() {
  return (
    <RouteGuard>
      <Suspense fallback={null}>
        <TasksPageContent />
      </Suspense>
    </RouteGuard>
  );
}

/* ===== Report Maintenance From Task Modal (Phase 1g) =====
   Spawns a maintenance task linked (relatedTaskId) to the operational task
   where a fault was noticed — e.g. a cleaner reporting a broken A/C. */
function ReportMaintenanceModal({
  sourceTask,
  unitLabel,
  onClose,
  onSubmit,
}: {
  sourceTask: Task;
  unitLabel: string;
  onClose: () => void;
  onSubmit: (payload: {
    title: string;
    description: string;
    faultType: MaintenanceFaultType;
    priority: TaskPriority;
  }) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [faultType, setFaultType] = useState<MaintenanceFaultType>('other');

  const inputCls =
    'w-full px-3 py-2 border border-border bg-background rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    // Priority was removed from the tasks UI entirely (user request) — the
    // spawned report just carries the standard default.
    onSubmit({ title: title.trim(), description: description.trim(), faultType, priority: 'medium' });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <form onSubmit={submit} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-card text-card-foreground" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <h2 className={`${modalTitleCls} flex items-center gap-2`}>
            <Wrench size={18} className="text-amber-600 dark:text-amber-400" /> إبلاغ عن مشكلة صيانة
          </h2>
          <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>
        <div className="space-y-4 p-5">
          {/* Context: which task/unit this report is linked to. */}
          <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-surface px-3 py-2 text-xs text-muted-foreground">
            <Link2 size={14} className="mt-0.5 shrink-0" />
            <span>
              سيتم ربط بلاغ الصيانة بمهمة التنظيف «<strong>{sourceTask.title}</strong>» — {unitLabel}
            </span>
          </div>
          <div>
            <label className={`block ${labelCls} mb-1`}>عنوان المشكلة</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="مثال: عطل في المكيف بغرفة النوم" className={inputCls} />
          </div>
          <div>
            <label className={`block ${labelCls} mb-1`}>نوع العطل</label>
            <select value={faultType} onChange={(e) => setFaultType(e.target.value as MaintenanceFaultType)} className={inputCls}>
              {FAULT_TYPE_KEYS.map((key) => (
                <option key={key} value={key}>{FAULT_TYPES[key].labelAr}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={`block ${labelCls} mb-1`}>وصف المشكلة</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="تفاصيل إضافية تساعد الفني…" className={inputCls} />
          </div>
        </div>
        <div className="flex gap-2 border-t p-5">
          <button type="submit" className={`flex-1 rounded-full bg-amber-600 py-2.5 text-white shadow-md shadow-amber-600/25 transition-colors hover:bg-amber-700 ${buttonCls}`}>
            إنشاء بلاغ الصيانة
          </button>
          <button type="button" onClick={onClose} className={`rounded-full bg-muted px-5 py-2.5 text-muted-foreground hover:bg-muted/70 ${buttonCls}`}>إلغاء</button>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Manage custom task categories (admin-only). Lets the admin create new task
// categories (label + color) and delete existing ones. Built-in categories
// (تنظيف / صيانة) are shown but cannot be edited or removed. "مهمة عامة"
// (general) is deliberately excluded from this list — task creation is
// scoped to cleaning/maintenance only (see /tasks/new's categoryOptions);
// the type value itself still exists for any pre-existing tasks/filters.
// ---------------------------------------------------------------------------
function ManageCategoriesModal({ onClose }: { onClose: () => void }) {
  const { taskCategories, tasks, addTaskCategory, deleteTaskCategory } = useAppStore();
  const fmt = useFormat();
  const [labelAr, setLabelAr] = useState('');
  const [color, setColor] = useState<string>(TASK_CATEGORY_COLORS[0] ?? 'violet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const builtins: { key: string; labelAr: string }[] = [
    { key: 'cleaning', labelAr: 'تنظيف' },
    { key: 'maintenance', labelAr: 'صيانة' },
  ];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = labelAr.trim();
    if (!trimmed) { setError('أدخل اسم التصنيف'); return; }
    // Guard against a duplicate Arabic label (server also enforces key uniqueness).
    const dup = [...builtins, ...taskCategories].some((c) => c.labelAr === trimmed);
    if (dup) { setError('يوجد تصنيف بنفس الاسم بالفعل'); return; }
    setBusy(true);
    setError(null);
    const saved = await addTaskCategory({ labelAr: trimmed, color });
    setBusy(false);
    if (!saved) { setError('تعذّر إنشاء التصنيف. حاول مرة أخرى.'); return; }
    setLabelAr('');
    setColor(TASK_CATEGORY_COLORS[0] ?? 'violet');
  };

  const handleDelete = async (id: string, key: string) => {
    const used = tasks.filter((t) => t.type === key).length;
    const ok = await confirmDialog({
      title: 'حذف التصنيف؟',
      message: used > 0
        ? `التصنيف مستخدم في ${fmt.number(used)} مهمة، وسيبقى اسمه ظاهراً عليها.`
        : 'لن يعود التصنيف متاحاً عند إنشاء مهمة جديدة.',
      confirmLabel: 'حذف التصنيف',
      tone: 'destructive',
    });
    if (!ok) return;
    await deleteTaskCategory(id);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card text-card-foreground" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <h2 className={`${modalTitleCls} flex items-center gap-2`}>
            <Tags size={20} className="text-primary" />
            إدارة تصنيفات المهام
          </h2>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="space-y-6 p-5">
          {/* Create form */}
          <form onSubmit={handleCreate} className="space-y-3">
            <p className="text-sm font-semibold">إضافة تصنيف مخصص</p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="flex-1">
                <label className={`block ${labelCls} mb-1 text-muted-foreground`}>اسم التصنيف</label>
                <input
                  type="text"
                  value={labelAr}
                  onChange={e => { setLabelAr(e.target.value); setError(null); }}
                  placeholder="مثال: فحص أمني"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
              <div>
                <label className={`block ${labelCls} mb-1 text-muted-foreground`}>اللون</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {TASK_CATEGORY_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={c}
                      className={`size-7 rounded-full ${TASK_CATEGORY_PALETTE[c].dot} transition-transform ${
                        color === c ? 'scale-110 ring-2 ring-primary ring-offset-2 ring-offset-card' : 'opacity-70 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <button type="submit" disabled={busy} className="lux-btn disabled:opacity-60">
              <Plus size={16} />
              <span>{busy ? 'جارٍ الإضافة…' : 'إضافة التصنيف'}</span>
            </button>
          </form>

          {/* Built-in categories (read-only) */}
          <div>
            <p className="mb-2 text-sm font-semibold">التصنيفات المدمجة</p>
            <div className="space-y-2">
              {builtins.map((b) => {
                const cat = resolveTaskCategory(b.key, taskCategories);
                return (
                  <div key={b.key} className="flex items-center gap-2.5 rounded-lg border border-border bg-muted/60 p-2.5">
                    <span className={`size-3 rounded-full ${cat.dot}`} />
                    <span className="flex-1 text-sm text-foreground">{b.labelAr}</span>
                    <span className="text-xs text-muted-foreground/70">مدمج</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom categories */}
          <div>
            <p className="mb-2 text-sm font-semibold">التصنيفات المخصصة</p>
            {taskCategories.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border py-4 text-center text-sm text-muted-foreground/70">
                لا توجد تصنيفات مخصصة بعد
              </p>
            ) : (
              <div className="space-y-2">
                {taskCategories.map((c) => {
                  const cat = resolveTaskCategory(c.key, taskCategories);
                  const used = tasks.filter((t) => t.type === c.key).length;
                  return (
                    <div key={c.id} className="flex items-center gap-2.5 rounded-lg border border-border p-2.5">
                      <span className={`size-3 rounded-full ${cat.dot}`} />
                      <span className="flex-1 text-sm text-foreground">{c.labelAr}</span>
                      {used > 0 && <span className="text-xs text-muted-foreground/70">{used} مهمة</span>}
                      <button
                        type="button"
                        onClick={() => handleDelete(c.id, c.key)}
                        className="rounded-lg p-1.5 text-rose-500 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
                        aria-label="حذف"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t p-5">
          <button type="button" onClick={onClose} className={`rounded-full bg-muted px-5 py-2.5 text-muted-foreground hover:bg-muted/70 ${buttonCls}`}>إغلاق</button>
        </div>
      </div>
    </div>
  );
}
