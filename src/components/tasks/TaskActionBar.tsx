'use client';

// TaskActionBar — the permission-gated action row extracted from
// TaskBoardCard (previously inline at its L237-307). Shared between
// TaskBoardCard/TaskListView ('card' variant: forward action + reject +
// distribute + a single "التفاصيل" button that opens the unified
// TaskDetailsDrawer + the "⋯" secondary-actions menu) and
// TaskDetailsDrawer's own sticky footer ('drawer' variant: same forward/
// reject/distribute/secondary actions, but no details/history button since
// the drawer already IS the details view — the audit timeline is inline
// there instead of a separate History button+modal).

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Lock,
  RotateCcw,
  ListChecks,
  Trash2,
  Wrench,
  StickyNote,
  UserCheck,
  MoreHorizontal,
} from 'lucide-react';
import { Task, User as UserT } from '@/types';
import { forwardActionFor, canPerformTransition, canDistribute, TaskTransition } from '@/lib/task-permissions';
import { taskButtonOutlineSmCls } from './task-ui';
import { metaCls } from '../ui/typography';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

const TRANSITION_TKEY: Record<TaskTransition, TranslationKey> = {
  assign: 'action.assign',
  start: 'action.start',
  complete: 'action.complete',
  approve: 'action.approve',
  reject: 'action.reject',
};

export default function TaskActionBar({
  task,
  currentUser,
  t,
  variant,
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
  currentUser: UserT | null;
  t: (key: TranslationKey) => string;
  /** 'card' shows the "التفاصيل" button (opens the drawer); 'drawer' omits it
   *  — the drawer already IS the details view. */
  variant: 'card' | 'drawer';
  canDeleteTasks: boolean;
  canAddNote: boolean;
  canReportMaintenance: boolean;
  onOpenDetail?: () => void;
  onForward: (transition: TaskTransition) => void;
  onReject: () => void;
  onDistribute: () => void;
  onAddNote: () => void;
  onReportMaintenance: () => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const forward = forwardActionFor(currentUser, task);
  const rejectPerm = task.status === 'completed' ? canPerformTransition(currentUser, task, 'reject') : { allowed: false };
  const distributePerm = canDistribute(currentUser, task);
  const hasSecondaryActions = canAddNote || (canReportMaintenance && task.type === 'cleaning') || canDeleteTasks;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${variant === 'card' ? 'border-t pt-3' : ''}`}>
      {rejectPerm.allowed && (
        <button onClick={onReject} className={`${taskButtonOutlineSmCls} text-destructive`}>
          <RotateCcw /> {t('action.reject')}
        </button>
      )}
      {distributePerm.allowed && (
        <button onClick={onDistribute} className={taskButtonOutlineSmCls}>
          <UserCheck /> توزيع
        </button>
      )}
      {forward && forward.permission.allowed && (
        <button onClick={() => onForward(forward.transition)} className={taskButtonOutlineSmCls}>
          <ArrowRight /> {t(TRANSITION_TKEY[forward.transition])}
        </button>
      )}
      {forward && !forward.permission.allowed && forward.permission.reasonAr && !distributePerm.allowed && (
        <span className={`inline-flex items-center gap-1 rounded-md border bg-muted px-3 py-1.5 ${metaCls}`}>
          <Lock size={11} />
          {forward.permission.reasonAr}
        </span>
      )}

      <div className="me-auto flex items-center gap-2">
        {variant === 'card' && onOpenDetail && (
          <button onClick={onOpenDetail} title={t('tasks.details')} className={taskButtonOutlineSmCls}>
            <ListChecks /> {t('tasks.details')}
          </button>
        )}

        {hasSecondaryActions && (
          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenuOpen((v) => !v)} title="المزيد" className={taskButtonOutlineSmCls}>
              <MoreHorizontal />
            </button>
            {menuOpen && (
              // In the drawer the bar sits in a sticky footer at the panel's
              // very bottom, and the panel clips with overflow-hidden — a
              // downward menu would render entirely outside it (invisible).
              // So the drawer variant drops UP; cards keep dropping down.
              <div className={`absolute end-0 z-10 min-w-44 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lifted ${
                variant === 'drawer' ? 'bottom-full mb-1' : 'mt-1'
              }`}>
                {canAddNote && (
                  <button
                    onClick={() => { setMenuOpen(false); onAddNote(); }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <StickyNote size={13} /> إضافة ملاحظة
                  </button>
                )}
                {canReportMaintenance && task.type === 'cleaning' && (
                  <button
                    onClick={() => { setMenuOpen(false); onReportMaintenance(); }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Wrench size={13} /> أبلغ عن صيانة
                  </button>
                )}
                {canDeleteTasks && (
                  <button
                    onClick={() => { setMenuOpen(false); onDelete(); }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                  >
                    <Trash2 size={13} /> حذف المهمة
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
