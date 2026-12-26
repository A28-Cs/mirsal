'use client';

// TaskListView — a flat, information-dense row list, the second of the
// module's three interchangeable views (board/list/table). Consumes the
// same `rows` (already scoped/filtered/sorted) as TaskKanban and TaskTable.
// Each row surfaces status/priority/assignee/date at a glance; the row's
// own action bar covers the same forward/reject/distribute/secondary
// actions as the board card, and clicking anywhere else on the row opens
// TaskDetailsDrawer.

import { useState } from 'react';
import { Building2, CalendarDays, User as UserIcon } from 'lucide-react';
import { TaskCategory, User } from '@/types';
import { resolveTaskCategory } from '@/lib/config';
import { DecoratedTask } from '@/lib/tasks/derive';
import StatusBadge from './StatusBadge';
import TaskActionBar from './TaskActionBar';
import { taskButtonOutlineCls } from './task-ui';
import { cardTitleCls, metaCls, emptyStateCls, badgeCls } from '../ui/typography';
import { useFormat } from '@/lib/time/useFormat';
import type { TaskBoardCaps, TaskBoardHandlers } from './TaskKanban';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

const STEP = 15;

export default function TaskListView({
  rows,
  taskCategories,
  currentUser,
  t,
  caps,
  on,
}: {
  rows: DecoratedTask[];
  taskCategories: TaskCategory[];
  currentUser: User | null;
  t: (key: TranslationKey) => string;
  caps: TaskBoardCaps;
  on: TaskBoardHandlers;
}) {
  const fmt = useFormat();
  const [visible, setVisible] = useState(STEP);
  const shown = rows.slice(0, visible);

  if (rows.length === 0) {
    return (
      <p className={`rounded-2xl border border-dashed p-6 text-center ${emptyStateCls}`}>لا توجد مهام هنا</p>
    );
  }

  return (
    <div className="space-y-2">
      {shown.map((row) => {
        const category = resolveTaskCategory(row.task.type, taskCategories);
        return (
          <article
            key={row.task.id}
            className="rounded-2xl border bg-card p-4 shadow-soft transition-shadow hover:shadow-lifted"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <button type="button" onClick={() => on.openDetail(row.task.id)} className="min-w-0 flex-1 text-start">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 ${badgeCls} ${category.bg} ${category.text}`}>{category.labelAr}</span>
                  <StatusBadge status={row.task.status} overdue={row.overdue} />
                </div>
                <h3 className={`mt-2 truncate ${cardTitleCls}`}>{row.task.title}</h3>
                {(row.property || row.unit) && (
                  <p className={`mt-1 flex items-center gap-1 ${metaCls}`}>
                    <Building2 size={12} /> {row.property?.nameAr} — {t('detail.unit')} {row.unit?.unitNumber}
                  </p>
                )}
              </button>

              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className={`flex items-center gap-1 ${metaCls} ${row.overdue ? 'font-medium text-destructive' : ''}`}>
                  <CalendarDays size={12} /> {fmt.dateShort(row.task.scheduledDate)}
                </span>
                <span className={`flex items-center gap-1 ${metaCls}`}>
                  <UserIcon size={12} /> {row.assignee ? (row.assignee.companyName ?? row.assignee.name) : t('tasks.filter.unassigned')}
                </span>
              </div>
            </div>

            <div className="mt-3 border-t pt-3">
              <TaskActionBar
                task={row.task}
                currentUser={currentUser}
                t={t}
                variant="card"
                canDeleteTasks={caps.canDeleteTasks}
                canAddNote={caps.canAddNote}
                canReportMaintenance={caps.canReportMaintenance}
                onOpenDetail={() => on.openDetail(row.task.id)}
                onForward={(transition) => on.forward(row.task, transition)}
                onReject={() => on.reject(row.task)}
                onDistribute={() => on.distribute(row.task)}
                onAddNote={() => on.addNote(row.task)}
                onReportMaintenance={() => on.reportMaintenance(row.task)}
                onDelete={() => on.delete(row.task)}
              />
            </div>
          </article>
        );
      })}
      {rows.length > visible && (
        <button onClick={() => setVisible((v) => v + STEP)} className={`${taskButtonOutlineCls} w-full`}>
          {t('tasks.showMore')}
        </button>
      )}
    </div>
  );
}
