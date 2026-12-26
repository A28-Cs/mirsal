'use client';

import { useMemo, useState } from 'react';
import { X, UserCheck } from 'lucide-react';
import { Task, User } from '@/types';
import { workerRoleForTaskType } from '@/lib/task-permissions';
import { modalTitleCls, labelCls, buttonCls } from '../ui/typography';

/**
 * Dialog a supervisor uses to hand a task they were assigned down to one of
 * their own workers — the second step of the admin/operator → supervisor →
 * worker chain. The task stays `assigned`; only `assignedTo` moves.
 */
export default function DistributeTaskModal({
  task,
  users,
  supervisorId,
  onClose,
  onConfirm,
}: {
  task: Task;
  users: User[];
  /** The distributing supervisor's own id — workers are limited to their own
   * crew (User.supervisorId === this), never another supervisor's, even
   * within the same company. */
  supervisorId?: string;
  onClose: () => void;
  onConfirm: (workerId: string) => void;
}) {
  const [workerId, setWorkerId] = useState('');

  const workers = useMemo(() => {
    const role = workerRoleForTaskType(task.type);
    return users.filter(
      (u) => u.role === role && u.isActive && (!supervisorId || u.supervisorId === supervisorId),
    );
  }, [users, task.type, supervisorId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-card text-card-foreground" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className={modalTitleCls}>توزيع المهمة على عامل</h2>
            <p className="text-xs text-muted-foreground">{task.title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="space-y-4 p-5">
          {workers.length === 0 ? (
            <p className="rounded-lg border border-border bg-muted p-4 text-sm text-muted-foreground">
              لا يوجد عمال متاحون في فريقك لهذا النوع من المهام. أضف عاملاً أولاً من صفحة المستخدمين.
            </p>
          ) : (
            <div>
              <label className={`block ${labelCls} mb-1 text-muted-foreground`}>العامل المنفّذ *</label>
              <select
                value={workerId}
                onChange={e => setWorkerId(e.target.value)}
                autoFocus
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="">اختر العامل…</option>
                {workers.map(w => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground/70">
                سيصل إشعار للعامل بالمهمة، ويظل السجل تحت إشرافك للاعتماد بعد الإنجاز.
              </p>
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              disabled={!workerId}
              onClick={() => workerId && onConfirm(workerId)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-primary-foreground shadow-md shadow-primary/25 transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 ${buttonCls}`}
            >
              <UserCheck size={18} />
              <span>تأكيد التوزيع</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`rounded-full border border-border px-5 py-2.5 text-muted-foreground transition-colors hover:bg-muted ${buttonCls}`}
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
