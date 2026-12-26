'use client';

import { useState } from 'react';
import { X, Check } from 'lucide-react';
import { Task, MaintenanceFaultType } from '@/types';
import PhotoUpload from './PhotoUpload';
import { FAULT_TYPES, FAULT_TYPE_KEYS } from '@/lib/tasks/fault-types';

export interface CompletePayload {
  photoAfter: string[];
  technicianNotes?: string;
  faultType?: MaintenanceFaultType;
  spareParts?: string[];
  cost?: number;
}

/**
 * Dialog the assigned worker uses to finish a task. Enforces at least one
 * "after" photo (matching the permission rule) and, for maintenance tasks,
 * captures the completion report (fault type, notes, spare parts, cost).
 */
export default function CompleteTaskDialog({
  task,
  onClose,
  onConfirm,
}: {
  task: Task;
  onClose: () => void;
  onConfirm: (payload: CompletePayload) => void;
}) {
  const isMaintenance = task.type === 'maintenance';

  const [photoAfter, setPhotoAfter] = useState<string[]>(task.photoAfter ?? []);
  const [technicianNotes, setTechnicianNotes] = useState(task.technicianNotes ?? '');
  const [faultType, setFaultType] = useState<MaintenanceFaultType>(task.faultType ?? 'other');
  const [sparePartsText, setSparePartsText] = useState((task.spareParts ?? []).join('، '));
  const [cost, setCost] = useState<string>(task.cost != null ? String(task.cost) : '');

  // Close-guard mirror (server also enforces it): a cleaning/maintenance task
  // needs BOTH a "before" and an "after" photo before it can be finished.
  const hasBefore = (task.photoBefore?.length ?? 0) > 0;
  const canSubmit = photoAfter.length > 0 && hasBefore;

  const handleConfirm = () => {
    if (!canSubmit) return;
    const spareParts = sparePartsText
      .split(/[،,]/)
      .map(s => s.trim())
      .filter(Boolean);
    onConfirm({
      photoAfter,
      technicianNotes: technicianNotes.trim() || undefined,
      ...(isMaintenance
        ? {
            faultType,
            spareParts: spareParts.length ? spareParts : undefined,
            cost: cost.trim() ? Number(cost) : undefined,
          }
        : {}),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card text-card-foreground" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className="text-lg font-bold">إنهاء المهمة</h2>
            <p className="text-xs text-muted-foreground">{task.title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted"><X size={20} /></button>
        </div>

        <div className="space-y-4 p-5">
          {/* Show the "before" (arrival) photos for reference + guard notice. */}
          {hasBefore ? (
            <div>
              <p className="mb-2 text-sm font-medium text-muted-foreground">صور «قبل» (عند الوصول)</p>
              <div className="flex flex-wrap gap-1.5">
                {task.photoBefore!.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt={`قبل ${i + 1}`} className="size-16 rounded-md border border-border object-cover" />
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-500/25 dark:bg-amber-500/10">
              <p className="text-xs text-amber-700 dark:text-amber-400">
                صورة «قبل» مفقودة — لا يمكن إغلاق المهمة قبل رفع صورتي «قبل» و«بعد».
              </p>
            </div>
          )}

          {/* Required: after photos */}
          <div>
            <PhotoUpload
              label='صور "بعد" (إلزامية) *'
              value={photoAfter}
              onChange={setPhotoAfter}
              max={6}
            />
            {photoAfter.length === 0 && (
              <p className="mt-1 text-xs text-destructive">يجب إرفاق صورة «بعد» واحدة على الأقل قبل الإنهاء.</p>
            )}
          </div>

          {isMaintenance && (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-muted-foreground">نوع العطل</label>
                  <select
                    value={faultType}
                    onChange={e => setFaultType(e.target.value as MaintenanceFaultType)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    {FAULT_TYPE_KEYS.map((key) => (
                      <option key={key} value={key}>{FAULT_TYPES[key].labelAr}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-muted-foreground">التكلفة (ريال)</label>
                  <input
                    type="number"
                    min="0"
                    value={cost}
                    onChange={e => setCost(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-muted-foreground">قطع الغيار المستخدمة</label>
                <input
                  type="text"
                  value={sparePartsText}
                  onChange={e => setSparePartsText(e.target.value)}
                  placeholder="افصل بينها بفاصلة: صمام، خرطوم…"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-muted-foreground">ملاحظات {isMaintenance ? 'الفني' : 'العامل'}</label>
            <textarea
              value={technicianNotes}
              onChange={e => setTechnicianNotes(e.target.value)}
              rows={3}
              placeholder="ملاحظات حول العمل المنجز…"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleConfirm}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-md shadow-primary/25 transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check size={18} />
              <span>تأكيد الإنهاء</span>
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
