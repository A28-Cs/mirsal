'use client';

// TaskKanban — the 3-column board view, extracted verbatim (pixel-identical)
// from src/app/(dashboard)/tasks/page.tsx's previous inline JSX. Consumes the
// SAME filtered+sorted `rows` the list/table views use, so all three views
// and the summary cards above them always agree.
//
// Drag & drop (Operational Task Workspace redesign): a card becomes draggable
// ONLY when its natural forward transition (forwardActionFor) crosses into a
// DIFFERENT column AND the current user is allowed to perform it — in this
// board's 3-column shape that is exactly 'start' (assigned→in_progress) and
// 'complete' (in_progress→completed), both worker-only actions. Dropping on
// the (sole) valid target column re-verifies permission and then calls the
// EXACT SAME `on.forward` handler the button uses — so 'start' still opens
// the arrival-photo dialog and 'complete' still runs the checklist gate. The
// drop itself never mutates task state directly. Invalid columns never call
// preventDefault() in dragOver, so the browser shows its native "not allowed"
// cursor there — that IS the rejection feedback. Buttons remain the primary
// (and, on touch devices, the only) path: HTML5 DnD does not fire on touch.

import { useState } from 'react';
import { Task, TaskCategory, User } from '@/types';
import { BOARD_COLUMNS, BoardColumnKey, DecoratedTask, columnOfStatus } from '@/lib/tasks/derive';
import { forwardActionFor, TaskTransition } from '@/lib/task-permissions';
import TaskBoardCard from './TaskBoardCard';
import { taskButtonOutlineCls } from './task-ui';
import { sectionTitleCls, metaCls, emptyStateCls } from '../ui/typography';
import { useFormat } from '@/lib/time/useFormat';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

export interface TaskBoardCaps {
  canDeleteTasks: boolean;
  canAddNote: boolean;
  canReportMaintenance: boolean;
}

export interface TaskBoardHandlers {
  openDetail: (taskId: string) => void;
  forward: (task: Task, transition: TaskTransition) => void;
  reject: (task: Task) => void;
  distribute: (task: Task) => void;
  addNote: (task: Task) => void;
  reportMaintenance: (task: Task) => void;
  delete: (task: Task) => void;
}

interface DragState {
  taskId: string;
  targetCol: BoardColumnKey;
  transition: TaskTransition;
}

export default function TaskKanban({
  rows,
  taskCategories,
  currentUser,
  t,
  todayISO,
  visibleCounts,
  onShowMore,
  caps,
  on,
}: {
  rows: DecoratedTask[];
  taskCategories: TaskCategory[];
  currentUser: User | null;
  t: (key: TranslationKey) => string;
  todayISO: string;
  visibleCounts: Record<BoardColumnKey, number>;
  onShowMore: (col: BoardColumnKey) => void;
  caps: TaskBoardCaps;
  on: TaskBoardHandlers;
}) {
  const fmt = useFormat();
  const [dragging, setDragging] = useState<DragState | null>(null);

  const dragTargetFor = (row: DecoratedTask): DragState | null => {
    const fwd = forwardActionFor(currentUser, row.task);
    if (!fwd || !fwd.permission.allowed) return null;
    const targetCol = columnOfStatus(fwd.target);
    if (targetCol === row.column) return null;
    return { taskId: row.task.id, targetCol, transition: fwd.transition };
  };

  const handleDrop = (col: BoardColumnKey) => {
    if (!dragging || dragging.targetCol !== col) return;
    const row = rows.find((r) => r.task.id === dragging.taskId);
    setDragging(null);
    if (!row) return;
    // Re-verify at drop time in case permissions/status shifted mid-drag.
    const fwd = forwardActionFor(currentUser, row.task);
    if (!fwd || !fwd.permission.allowed || columnOfStatus(fwd.target) !== col) return;
    on.forward(row.task, fwd.transition);
  };

  return (
    <div className="grid gap-6 md:grid-cols-3">
      {BOARD_COLUMNS.map((col) => {
        const columnRows = rows.filter((r) => r.column === col.key);
        const visible = visibleCounts[col.key];
        const shown = columnRows.slice(0, visible);
        const isDropTarget = dragging?.targetCol === col.key;
        return (
          <section
            key={col.key}
            className={`space-y-3 rounded-2xl transition-colors ${isDropTarget ? 'bg-primary/5 ring-2 ring-primary/40' : ''}`}
            onDragOver={(e) => { if (isDropTarget) e.preventDefault(); }}
            onDrop={(e) => { if (isDropTarget) { e.preventDefault(); handleDrop(col.key); } }}
          >
            <h2 className={`flex items-center gap-2 px-1 ${sectionTitleCls}`}>
              {col.label}
              <span className={`rounded-full bg-secondary px-2 py-0.5 ${metaCls}`}>{fmt.number(columnRows.length)}</span>
            </h2>
            <div className="space-y-3 px-1">
              {shown.map((row) => {
                const drag = dragTargetFor(row);
                return (
                  <div
                    key={row.task.id}
                    draggable={!!drag}
                    onDragStart={(e) => {
                      if (!drag) return;
                      e.dataTransfer.setData('text/plain', row.task.id);
                      e.dataTransfer.effectAllowed = 'move';
                      setDragging(drag);
                    }}
                    onDragEnd={() => setDragging(null)}
                    className={dragging?.taskId === row.task.id ? 'opacity-50' : undefined}
                  >
                    <TaskBoardCard
                      task={row.task}
                      unit={row.unit}
                      property={row.property}
                      assignedUser={row.assignee}
                      taskCategories={taskCategories}
                      currentUser={currentUser}
                      t={t}
                      todayISO={todayISO}
                      sourceTaskTitle={row.sourceTaskTitle}
                      spawnedCount={row.spawnedCount}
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
                );
              })}
              {shown.length === 0 && (
                <p className={`rounded-2xl border border-dashed p-6 text-center ${emptyStateCls} ${isDropTarget ? 'border-primary/40' : ''}`}>
                  {isDropTarget ? t('tasks.dropHere') : 'لا توجد مهام هنا'}
                </p>
              )}
            </div>
            {columnRows.length > visible && (
              <button onClick={() => onShowMore(col.key)} className={`${taskButtonOutlineCls} w-full`}>
                {t('tasks.showMore')}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
