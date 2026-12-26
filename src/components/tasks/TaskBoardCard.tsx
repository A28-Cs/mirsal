'use client';

// TaskBoardCard — pixel-faithful port of the "Clean Sweep" reference's
// <TaskCard> (design/Samples/Clean Sweep (1)/src/routes/index.tsx): same
// shadow-soft/hover:shadow-lifted card, same section order (category+priority
// → title/unit → all work-item chips → instructions box → date/time/repeat →
// assignee chip → action row), same "assignee chip before name" RTL layout.
//
// IMPORTANT: the reference's action row is literal "نقل إلى <status>" buttons
// that jump the task straight to a column. VIORA does NOT reproduce that —
// every forward action still goes through the exact same permission/dialog
// machinery as before (forwardActionFor + canPerformTransition, the arrival/
// completion photo dialogs, and the pre-completion checklist gate) via the
// shared TaskActionBar. Only the BUTTON STYLING (outline/sm, matching the
// reference's Button variant="outline" size="sm") is shared; the actions
// themselves are VIORA's.
//
// Operational Task Workspace redesign: the action bar itself now lives in
// TaskActionBar.tsx (shared with TaskListView and TaskDetailsDrawer's
// footer), and the old separate "التفاصيل"/"السجل" buttons are unified into
// one "التفاصيل" button that opens TaskDetailsDrawer — the drawer's own
// Activity tab replaces the standalone TaskHistoryModal on this page.

import {
  Camera,
  CheckCircle2,
  CalendarDays,
  Clock,
  User,
  Wrench,
  Link2,
} from 'lucide-react';
import { Task, User as UserT, Property, Unit, TaskCategory } from '@/types';
import { resolveTaskCategory } from '@/lib/config';
import { TaskTransition } from '@/lib/task-permissions';
import { recurrenceLabelAr } from '@/lib/tasks/recurrence';
import { isOverdue } from '@/lib/tasks/derive';
import { useFormat } from '@/lib/time/useFormat';
import StatusBadge from './StatusBadge';
import TaskActionBar from './TaskActionBar';
import { cardTitleCls, badgeCls, badgeMicroCls, metaCls } from '../ui/typography';
import { FAULT_TYPES } from '@/lib/tasks/fault-types';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

export default function TaskBoardCard({
  task,
  unit,
  property,
  assignedUser,
  taskCategories,
  currentUser,
  t,
  todayISO,
  sourceTaskTitle,
  spawnedCount,
  canDeleteTasks,
  canAddNote,
  canReportMaintenance,
  onOpenDetail,
  onForward,
  onReject,
  onDistribute,
  onAddNote,
  onReportMaintenance,
  onDelete,
}: {
  task: Task;
  unit?: Unit;
  property?: Property;
  assignedUser?: UserT;
  taskCategories: TaskCategory[];
  currentUser: UserT | null;
  t: (key: TranslationKey) => string;
  /** YYYY-MM-DD "today" (user timezone) — drives the overdue indicator. */
  todayISO: string;
  sourceTaskTitle?: string;
  spawnedCount: number;
  canDeleteTasks: boolean;
  canAddNote: boolean;
  canReportMaintenance: boolean;
  onOpenDetail: () => void;
  onForward: (transition: TaskTransition) => void;
  onReject: () => void;
  onDistribute: () => void;
  onAddNote: () => void;
  onReportMaintenance: () => void;
  onDelete: () => void;
}) {
  const fmt = useFormat();
  const category = resolveTaskCategory(task.type, taskCategories);
  const repeatLabel = recurrenceLabelAr(task.recurrence);
  const overdue = isOverdue(task, todayISO);

  const checklist = task.checklist ?? [];

  return (
    <article className="rounded-2xl border bg-card p-4 shadow-soft transition-shadow hover:shadow-lifted">
      {/* Category chip */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onOpenDetail}
          className={`rounded-full px-2.5 py-1 ${badgeCls} ${category.bg} ${category.text}`}
        >
          {category.labelAr}
        </button>

        {/* Fault classification — maintenance reports only. Carried over from
            the retired /maintenance dashboard, where the fault type was the
            first thing on a ticket card. */}
        {task.type === 'maintenance' && task.faultType && (
          <span className={`rounded-full px-2 py-0.5 ${badgeMicroCls} ${FAULT_TYPES[task.faultType].badge}`}>
            {FAULT_TYPES[task.faultType].labelAr}
          </span>
        )}
      </div>

      {/* Status (+ overdue) */}
      <div className="mt-2">
        <StatusBadge status={task.status} overdue={overdue} />
      </div>

      {/* Title + unit */}
      <button type="button" onClick={onOpenDetail} className="block w-full text-start">
        <h3 className={`mt-3 ${cardTitleCls}`}>{task.title}</h3>
        {(property || unit) && (
          <p className={`mt-1 ${metaCls}`}>
            {property?.nameAr} — {t('detail.unit')} {unit?.unitNumber}
          </p>
        )}
      </button>

      {/* All work-item chips (no cap — matches the reference exactly) */}
      {checklist.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {checklist.map((item) => (
            <span key={item.id} className={`rounded-full border bg-surface px-2 py-0.5 ${metaCls}`}>
              {item.label}
            </span>
          ))}
        </div>
      )}

      {task.description && (
        <p className="mt-2 rounded-lg bg-surface px-2.5 py-2 text-xs leading-5 text-muted-foreground">{task.description}</p>
      )}

      {/* Link indicators (Phase 1g — VIORA addition, not in the reference) */}
      {(sourceTaskTitle || spawnedCount > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {sourceTaskTitle && (
            <span className="flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground" title={`مرتبطة بمهمة: ${sourceTaskTitle}`}>
              <Link2 size={11} /> بلاغ من مهمة
            </span>
          )}
          {spawnedCount > 0 && (
            <span className="flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground" title="نتج عنها بلاغ/بلاغات صيانة">
              <Wrench size={11} /> {fmt.number(spawnedCount)} بلاغ صيانة
            </span>
          )}
        </div>
      )}

      {/* Date / time / recurrence */}
      <div className={`mt-3 flex flex-wrap gap-3 ${metaCls}`}>
        <span className={`flex items-center gap-1 ${overdue ? 'font-medium text-destructive' : ''}`}>
          <CalendarDays className="size-3.5" /> {fmt.dateShort(task.scheduledDate)}
        </span>
        {task.startTime && (
          <span className="flex items-center gap-1">
            <Clock className="size-3.5" /> {fmt.with(task.startTime, { hour: '2-digit', minute: '2-digit', hour12: false })}
            {task.endTime ? ` - ${fmt.with(task.endTime, { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}
          </span>
        )}
        {repeatLabel && <span>{repeatLabel}</span>}
      </div>

      {/* Photo badges (VIORA addition) */}
      {(task.photoReport?.length || task.photoBefore?.length || task.photoAfter?.length) ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {task.photoReport && task.photoReport.length > 0 && (
            <span className={`flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5 ${metaCls}`}><Camera size={11} /> {t('tasks.badge.report')}</span>
          )}
          {task.photoBefore && task.photoBefore.length > 0 && (
            <span className={`flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5 ${metaCls}`}><Camera size={11} /> {t('tasks.badge.arrival')}</span>
          )}
          {task.photoAfter && task.photoAfter.length > 0 && (
            <span className={`flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5 ${metaCls}`}><Camera size={11} /> {t('tasks.badge.after')}</span>
          )}
        </div>
      ) : null}

      {/* Assignee chip — avatar BEFORE the name in DOM order so it lands on
          the visual right in this RTL card (matches the reference exactly). */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5">
        {assignedUser ? (
          <span className="flex items-center gap-1.5 rounded-full bg-secondary py-0.5 pe-2.5 ps-0.5 text-xs">
            <span className={`flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground ${badgeMicroCls}`}>
              {(assignedUser.companyName ?? assignedUser.name).charAt(0)}
            </span>
            {assignedUser.companyName ?? assignedUser.name}
          </span>
        ) : (
          <span className={`flex items-center gap-1 ${metaCls}`}><User size={12} /> بدون إسناد</span>
        )}
        {task.status === 'approved' && (
          <span className={`rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-primary ${badgeCls}`}>
            <CheckCircle2 className="-mt-0.5 inline size-3" /> {t('tasks.doneAndApproved')}
          </span>
        )}
      </div>

      <div className="mt-4">
        <TaskActionBar
          task={task}
          currentUser={currentUser}
          t={t}
          variant="card"
          canDeleteTasks={canDeleteTasks}
          canAddNote={canAddNote}
          canReportMaintenance={canReportMaintenance}
          onOpenDetail={onOpenDetail}
          onForward={onForward}
          onReject={onReject}
          onDistribute={onDistribute}
          onAddNote={onAddNote}
          onReportMaintenance={onReportMaintenance}
          onDelete={onDelete}
        />
      </div>
    </article>
  );
}
