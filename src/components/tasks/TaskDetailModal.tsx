'use client';

// TaskDetailModal — opened when a user taps a task card.
//
// Shows the full details of a task (type, status, unit, schedule, assignee,
// description, photos) and — most importantly for field workers — the QUALITY
// CHECKLIST. The assigned worker can tick each item off as they do it; every
// item must be ticked before the task may be completed (the parent enforces the
// gate on the "complete" action). Non-assignees see the checklist read-only.

import { useMemo } from 'react';
import {
  X,
  Building2,
  Clock,
  User as UserIcon,
  Camera,
  CheckCircle2,
  AlertCircle,
  Square,
  CheckSquare,
  ListChecks,
} from 'lucide-react';
import Image from 'next/image';
import { Task, ChecklistItem, User } from '@/types';
import { taskStatusConfig } from '@/lib/config';
import { useWorkerLocale } from '@/lib/i18n/useWorkerLocale';
import { STATUS_KEY, PRIORITY_KEY } from '@/lib/tasks/derive';

export default function TaskDetailModal({
  task,
  currentUser,
  unitLabel,
  assigneeName,
  onClose,
  onToggleChecklistItem,
}: {
  task: Task;
  currentUser: User | null;
  unitLabel: string;
  assigneeName?: string;
  onClose: () => void;
  /** Toggle a single checklist item. Only enabled for the assigned worker. */
  onToggleChecklistItem: (itemId: string) => void;
}) {
  const { t, dir } = useWorkerLocale();
  const statusConf = taskStatusConfig[task.status];
  const checklist = useMemo(() => task.checklist ?? [], [task.checklist]);

  // Only the assigned worker may tick items, and only while the task is being
  // worked on (assigned/in_progress). Otherwise the checklist is read-only.
  const canTick =
    !!currentUser &&
    task.assignedTo === currentUser.id &&
    (task.status === 'assigned' || task.status === 'in_progress');

  const { doneCount, total } = useMemo(() => {
    const done = checklist.filter((c) => c.done).length;
    return { doneCount: done, total: checklist.length };
  }, [checklist]);

  const allDone = total > 0 && doneCount === total;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        dir={dir}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-card text-card-foreground sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b bg-card p-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className={`shrink-0 rounded-xl p-2.5 ${task.type === 'cleaning' ? 'bg-cyan-500/10' : 'bg-orange-500/10'}`}>
              {task.type === 'cleaning' ? (
                <CheckCircle2 size={20} className="text-cyan-600 dark:text-cyan-400" />
              ) : (
                <AlertCircle size={20} className="text-orange-600 dark:text-orange-400" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold">{task.title}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs ${statusConf.bg} ${statusConf.color}`}>
                  {t(STATUS_KEY[task.status])}
                </span>
                <span className="text-xs text-muted-foreground">
                  {task.type === 'cleaning' ? t('tasks.cleaning') : t('tasks.maintenance')} · {t('detail.priority')} {t(PRIORITY_KEY[task.priority])}
                </span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-2 hover:bg-muted">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Meta */}
          <div className="grid grid-cols-1 gap-2 text-sm text-muted-foreground">
            <span className="flex items-center gap-2">
              <Building2 size={15} className="text-muted-foreground/70" /> {unitLabel}
            </span>
            <span className="flex items-center gap-2">
              <Clock size={15} className="text-muted-foreground/70" /> {t('detail.scheduledDate')}: {task.scheduledDate}
            </span>
            {assigneeName && (
              <span className="flex items-center gap-2">
                <UserIcon size={15} className="text-muted-foreground/70" /> {t('detail.assignee')}: {assigneeName}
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

          {/* Notes (free-form supervisor note) */}
          {task.notes && (
            <div>
              <h3 className="mb-1 text-sm font-bold">{t('detail.notes')}</h3>
              <p className="whitespace-pre-wrap rounded-lg border border-primary/20 bg-surface p-3 text-sm leading-relaxed text-muted-foreground">{task.notes}</p>
            </div>
          )}

          {/* Checklist */}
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
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                {t('detail.checklistEmpty')}
              </p>
            ) : (
              <ul className="space-y-2">
                {checklist.map((item: ChecklistItem) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={!canTick}
                      onClick={() => canTick && onToggleChecklistItem(item.id)}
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

          {/* Photos */}
          {(task.photoReport?.length || task.photoBefore?.length || task.photoAfter?.length) ? (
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
          ) : null}
        </div>
      </div>
    </div>
  );
}
