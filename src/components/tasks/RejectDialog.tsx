'use client';

import { useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { Task } from '@/types';

/**
 * Dialog a supervisor uses to send a completed task back to the worker.
 * A reason is required and is stored on the audit entry's note.
 */
export default function RejectDialog({
  task,
  onClose,
  onConfirm,
}: {
  task: Task;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const canSubmit = reason.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-card text-card-foreground" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className="text-lg font-bold">إعادة المهمة للعامل</h2>
            <p className="text-xs text-muted-foreground">{task.title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-sm font-medium text-muted-foreground">سبب الإعادة *</label>
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              rows={3}
              autoFocus
              placeholder="وضّح ما يجب تصحيحه…"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-destructive/40"
            />
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => onConfirm(reason.trim())}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-destructive px-5 py-2.5 text-sm font-medium text-destructive-foreground shadow-md shadow-destructive/25 transition-colors hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw size={18} />
              <span>إعادة للعامل</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-border px-5 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted"
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
