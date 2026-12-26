'use client';

// TaskHistoryModal — the audit-trail modal for pages OTHER than /tasks
// (/tasks, OperationalCalendar), which still open it directly. On
// /tasks itself, TaskDetailsDrawer's own "النشاط" section renders the same
// TaskAuditTimeline inline instead of a separate modal. Tokenized to the
// shared semantic tokens (bg-card/text-foreground/border-border/…) so it
// renders correctly in dark mode on every page that opens it.

import { History, X } from 'lucide-react';
import { Task } from '@/types';
import { modalTitleCls } from '../ui/typography';
import TaskAuditTimeline from './TaskAuditTimeline';

export default function TaskHistoryModal({
  task,
  onClose,
}: {
  task: Task | null;
  onClose: () => void;
}) {
  if (!task) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card text-card-foreground" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div className="flex items-center gap-2">
            <History size={20} className="text-foreground" />
            <div>
              <h2 className={modalTitleCls}>سجل المهمة</h2>
              <p className="text-xs text-muted-foreground">{task.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="p-5">
          <TaskAuditTimeline task={task} />
        </div>
      </div>
    </div>
  );
}
