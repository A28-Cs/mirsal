'use client';

// TaskDetailsDrawer — the unified details/checklist/photos/activity/actions
// panel that replaces TaskDetailModal + TaskHistoryModal as the /tasks click
// target (Operational Task Workspace redesign). Desktop: a full-height side
// panel anchored to the inline-end edge. Mobile: a full-screen bottom sheet —
// the same `items-end sm:items-center` + `rounded-t-2xl` pattern
// TaskDetailModal already used for its own dialog, extended into a true
// side-panel on larger screens instead of a centered dialog.
//
// The checklist section is ported verbatim from TaskDetailModal (same
// `canTick` rule and gate hints); the action bar at the bottom is the SAME
// TaskActionBar the board/list views use (variant="drawer"), so every
// forward/reject/distribute/secondary action still goes through the exact
// permission checks and proof-photo dialogs as before — those dialogs simply
// render above this drawer (z-50 > the drawer's z-40).

import { useMemo } from 'react';
import {
  X,
  Building2,
  Clock,
  User as UserIcon,
  Camera,
  AlertCircle,
  Square,
  CheckSquare,
  ListChecks,
  Link2,
  Wrench,
} from 'lucide-react';
import Image from 'next/image';
import { ChecklistItem, TaskCategory, Task, User } from '@/types';
import { resolveTaskCategory } from '@/lib/config';
import { recurrenceLabelAr } from '@/lib/tasks/recurrence';
import { DecoratedTask } from '@/lib/tasks/derive';
import StatusBadge from './StatusBadge';
import TaskActionBar from './TaskActionBar';
import TaskAuditTimeline from './TaskAuditTimeline';
import type { TaskBoardCaps, TaskBoardHandlers } from './TaskKanban';
import { useFormat } from '@/lib/time/useFormat';
import { useWorkerLocale } from '@/lib/i18n/useWorkerLocale';
import { modalTitleCls, metaCls, badgeCls } from '../ui/typography';

export default function TaskDetailsDrawer({
  row,
  currentUser,
  taskCategories,
  caps,
  onClose,
  onToggleChecklistItem,
  on,
}: {
  row: DecoratedTask | null;
  currentUser: User | null;
  taskCategories: TaskCategory[];
  caps: TaskBoardCaps;
  onClose: () => void;
  onToggleChecklistItem: (task: Task, itemId: string) => void;
  on: TaskBoardHandlers;
}) {
  const { t, dir } = useWorkerLocale();
  const fmt = useFormat();
  const checklist = useMemo(() => row?.task.checklist ?? [], [row]);

  if (!row) return null;
  const { task } = row;
  const category = resolveTaskCategory(task.type, taskCategories);
  const repeatLabel = recurrenceLabelAr(task.recurrence);

  const canTick =
    !!currentUser &&
    task.assignedTo === currentUser.id &&
    (task.status === 'assigned' || task.status === 'in_progress');

  const doneCount = checklist.filter((c) => c.done).length;
  const total = checklist.length;
  const allDone = total > 0 && doneCount === total;

  const hasPhotos =
    (task.photoReport?.length ?? 0) > 0 || (task.photoBefore?.length ?? 0) > 0 || (task.photoAfter?.length ?? 0) > 0;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-stretch sm:justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50" />
      <div
        dir={dir}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-card shadow-lifted sm:h-full sm:max-h-none sm:w-full sm:max-w-lg sm:rounded-none sm:border-s"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b bg-card p-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 ${badgeCls} ${category.bg} ${category.text}`}>{category.labelAr}</span>
              <StatusBadge status={task.status} overdue={row.overdue} />
            </div>
            <h2 className={`mt-2 truncate ${modalTitleCls}`}>{task.title}</h2>
            {(row.property || row.unit) && (
              <p className={`mt-1 flex items-center gap-1.5 ${metaCls}`}>
                <Building2 size={13} /> {row.property?.nameAr} — {t('detail.unit')} {row.unit?.unitNumber}
              </p>
            )}
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-2 hover:bg-muted" aria-label="إغلاق">
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Meta */}
          <div className={`grid grid-cols-1 gap-2 ${metaCls}`}>
            <span className="flex items-center gap-2">
              <Clock size={15} className="text-muted-foreground/70" /> {t('detail.scheduledDate')}: {fmt.dateShort(task.scheduledDate)}
              {task.startTime && ` · ${fmt.time(task.startTime)}`}
              {task.endTime && ` – ${fmt.time(task.endTime)}`}
              {repeatLabel && ` · ${repeatLabel}`}
            </span>
            <span className="flex items-center gap-2">
              <UserIcon size={15} className="text-muted-foreground/70" /> {t('detail.assignee')}:{' '}
              {row.assignee ? (row.assignee.companyName ?? row.assignee.name) : t('tasks.filter.unassigned')}
            </span>
            {row.sourceTaskTitle && (
              <span className="flex items-center gap-2">
                <Link2 size={15} className="text-muted-foreground/70" /> مرتبطة بمهمة: {row.sourceTaskTitle}
              </span>
            )}
            {row.spawnedCount > 0 && (
              <span className="flex items-center gap-2">
                <Wrench size={15} className="text-muted-foreground/70" /> {fmt.number(row.spawnedCount)} بلاغ صيانة ناتج عن هذه المهمة
              </span>
            )}
          </div>

          {/* Description */}
          {task.description && (
            <div>
              <h3 className="mb-1 text-sm font-bold">{t('detail.description')}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{task.description}</p>
            </div>
          )}

          {/* Notes */}
          {task.notes && (
            <div>
              <h3 className="mb-1 text-sm font-bold">{t('detail.notes')}</h3>
              <p className="whitespace-pre-wrap rounded-lg border border-primary/20 bg-surface p-3 text-sm leading-relaxed text-muted-foreground">
                {task.notes}
              </p>
            </div>
          )}

          {/* Checklist — ported verbatim from TaskDetailModal (same canTick rule + gate hints). */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <ListChecks size={16} className="text-primary" /> {t('detail.checklist')}
              </h3>
              {total > 0 && (
                <span className={`text-xs font-medium ${allDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                  {doneCount} / {total}
                </span>
              )}
            </div>

            {total === 0 ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t('detail.checklistEmpty')}</p>
            ) : (
              <ul className="space-y-2">
                {checklist.map((item: ChecklistItem) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={!canTick}
                      onClick={() => canTick && onToggleChecklistItem(task, item.id)}
                      className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-start transition-colors ${
                        item.done
                          ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-500/25 dark:bg-emerald-500/10'
                          : 'border-border bg-card'
                      } ${canTick ? 'cursor-pointer hover:border-primary' : 'cursor-default'}`}
                    >
                      {item.done ? (
                        <CheckSquare size={18} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Square size={18} className="mt-0.5 shrink-0 text-muted-foreground/50" />
                      )}
                      <span className={`text-sm ${item.done ? 'text-emerald-800 line-through dark:text-emerald-300' : 'text-foreground'}`}>
                        {item.label}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {total > 0 && canTick && !allDone && (
              <p className="mt-2 flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                <AlertCircle size={12} /> {t('detail.checklistGate')}
              </p>
            )}
            {total > 0 && !canTick && task.status !== 'approved' && (
              <p className="mt-2 text-xs text-muted-foreground/70">
                {currentUser && task.assignedTo === currentUser.id
                  ? t('detail.checklistLockedSelf')
                  : t('detail.checklistLockedOther')}
              </p>
            )}
          </div>

          {/* Photos (translated labels — the worker-facing counterpart of the
              Activity section's own, differently-labeled photo strips). */}
          {hasPhotos && (
            <div className="space-y-3">
              {([
                [t('detail.photos.report'), task.photoReport],
                [t('detail.photos.arrival'), task.photoBefore],
                [t('detail.photos.after'), task.photoAfter],
              ] as [string, string[] | undefined][])
                .filter(([, photos]) => photos && photos.length > 0)
                .map(([label, photos]) => (
                  <div key={label}>
                    <h4 className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <Camera size={12} /> {label}
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {photos!.map((src, i) => (
                        <div key={i} className="relative size-20 overflow-hidden rounded-lg border border-border">
                          <Image src={src} alt={label} fill className="object-cover" unoptimized />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* Activity — the audit-trail timeline (photos hidden here since
              they're shown translated above). */}
          <div>
            <h3 className="mb-2 text-sm font-bold">{t('drawer.activity')}</h3>
            <TaskAuditTimeline task={task} hidePhotos />
          </div>
        </div>

        {/* Footer — same action bar as the board/list card. */}
        <div className="sticky bottom-0 border-t bg-card p-4">
          <TaskActionBar
            task={task}
            currentUser={currentUser}
            t={t}
            variant="drawer"
            canDeleteTasks={caps.canDeleteTasks}
            canAddNote={caps.canAddNote}
            canReportMaintenance={caps.canReportMaintenance}
            onForward={(transition) => on.forward(task, transition)}
            onReject={() => on.reject(task)}
            onDistribute={() => on.distribute(task)}
            onAddNote={() => on.addNote(task)}
            onReportMaintenance={() => on.reportMaintenance(task)}
            onDelete={() => on.delete(task)}
          />
        </div>
      </div>
    </div>
  );
}
