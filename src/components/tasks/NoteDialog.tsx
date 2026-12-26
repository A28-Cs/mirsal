'use client';

import { useState } from 'react';
import { X, StickyNote } from 'lucide-react';
import { Task } from '@/types';
import { modalTitleCls, labelCls, buttonCls } from '../ui/typography';

/**
 * Dialog a supervisor (or manager) uses to add a free-form note to a task.
 * The note is appended to the task's immutable audit trail AND mirrored onto
 * the persisted `task.notes` field, WITHOUT changing the task's status.
 */
export default function NoteDialog({
  task,
  onClose,
  onConfirm,
}: {
  task: Task;
  onClose: () => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState(task.notes ?? '');
  const canSubmit = note.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-card text-card-foreground" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className={modalTitleCls}>إضافة ملاحظة</h2>
            <p className="text-xs text-muted-foreground">{task.title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className={`block ${labelCls} mb-1 text-muted-foreground`}>الملاحظة *</label>
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={4}
              autoFocus
              placeholder="اكتب ملاحظتك حول هذه المهمة…"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            <p className="mt-1 text-xs text-muted-foreground/70">تُسجّل الملاحظة في سجل المهمة دون تغيير حالتها.</p>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => canSubmit && onConfirm(note.trim())}
              className={`flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-primary-foreground shadow-md shadow-primary/25 transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 ${buttonCls}`}
            >
              <StickyNote size={18} />
              <span>حفظ الملاحظة</span>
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
