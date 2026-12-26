'use client';

import { useState } from 'react';
import { X, ArrowRight } from 'lucide-react';
import { Task } from '@/types';
import PhotoUpload from './PhotoUpload';

/**
 * Dialog the assigned worker uses to START a task. Captures the "arrival"
 * (before) photo so there is documented proof of the site condition when the
 * worker arrived — the counterpart to the required "after" photo on complete.
 */
export default function StartTaskDialog({
  task,
  onClose,
  onConfirm,
}: {
  task: Task;
  onClose: () => void;
  onConfirm: (photoBefore: string[]) => void;
}) {
  const [photoBefore, setPhotoBefore] = useState<string[]>(task.photoBefore ?? []);
  const canSubmit = photoBefore.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card text-card-foreground" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className="text-lg font-bold">بدء التنفيذ</h2>
            <p className="text-xs text-muted-foreground">{task.title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="space-y-4 p-5">
          {/* Show the reported problem photos for reference, if any */}
          {task.photoReport && task.photoReport.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium text-muted-foreground">صورة البلاغ (من المُبلِّغ)</p>
              <div className="flex flex-wrap gap-1.5">
                {task.photoReport.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt={`بلاغ ${i + 1}`} className="size-16 rounded-md border border-border object-cover" />
                ))}
              </div>
            </div>
          )}

          <div>
            <PhotoUpload
              label='صور الوصول "قبل" (إلزامية) *'
              value={photoBefore}
              onChange={setPhotoBefore}
              max={6}
            />
            {!canSubmit && (
              <p className="mt-1 text-xs text-destructive">التقط صورة واحدة على الأقل عند الوصول قبل بدء العمل.</p>
            )}
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => canSubmit && onConfirm(photoBefore)}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-md shadow-primary/25 transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowRight size={18} />
              <span>تأكيد البدء</span>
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
