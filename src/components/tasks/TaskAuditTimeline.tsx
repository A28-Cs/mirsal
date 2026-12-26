'use client';

// TaskAuditTimeline — the photo evidence + ordered lifecycle timeline,
// extracted from TaskHistoryModal (previously inline there) so it can be
// reused both by TaskDetailsDrawer's own "النشاط" section (the unified
// /tasks click target) and by TaskHistoryModal itself, which stays a
// separate component for the pages that still open it directly
// (/tasks, OperationalCalendar). Tokenized to the .tasks-theme/
// .viora-app scopes (bg-white/text-gray-* → semantic tokens) so it now also
// renders correctly in dark mode wherever it's used.

import { History, User } from 'lucide-react';
import { Task, TaskAuditEntry } from '@/types';
import { actionLabelAr } from '@/lib/task-permissions';
import { roleConfig } from '@/lib/config';
import { badgeCls } from '../ui/typography';
import { useWorkerLocale } from '@/lib/i18n/useWorkerLocale';
import { useFormat } from '@/lib/time/useFormat';

function PhotoStrip({ title, photos }: { title: string; photos: string[] }) {
  if (photos.length === 0) {
    return (
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
        <p className="text-xs text-muted-foreground/60">لا توجد صور</p>
      </div>
    );
  }
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {photos.map((src, i) => (
          <a key={i} href={src} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${title} ${i + 1}`} className="size-14 rounded-md border border-border object-cover" />
          </a>
        ))}
      </div>
    </div>
  );
}

const DOT_COLOR: Record<TaskAuditEntry['action'], string> = {
  created: 'bg-status-new',
  assign: 'bg-status-assigned',
  start: 'bg-status-progress',
  complete: 'bg-status-completed',
  approve: 'bg-status-approved',
  reject: 'bg-destructive',
  note: 'bg-muted-foreground/40',
};

export default function TaskAuditTimeline({
  task,
  hidePhotos = false,
}: {
  task: Task;
  /** TaskDetailsDrawer renders its own translated (t()) photo section
   *  separately, so it passes true here to avoid showing the same photos
   *  twice. TaskHistoryModal (the only other consumer) leaves this false. */
  hidePhotos?: boolean;
}) {
  const { t } = useWorkerLocale();
  const log: TaskAuditEntry[] = task.auditLog ?? [];
  const hasCreated = log.some((e) => e.action === 'created');

  const fmt = useFormat();

  const hasPhotos =
    !hidePhotos &&
    ((task.photoReport?.length ?? 0) > 0 || (task.photoBefore?.length ?? 0) > 0 || (task.photoAfter?.length ?? 0) > 0);

  return (
    <div className="space-y-5">
      {hasPhotos && (
        <div className="grid grid-cols-3 gap-3">
          <PhotoStrip title="البلاغ" photos={task.photoReport ?? []} />
          <PhotoStrip title="الوصول (قبل)" photos={task.photoBefore ?? []} />
          <PhotoStrip title="الإنجاز (بعد)" photos={task.photoAfter ?? []} />
        </div>
      )}

      {log.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground">
          <History size={32} className="mx-auto mb-2 opacity-40" />
          {t('drawer.noActivity')}
        </div>
      ) : (
        <ol className="relative space-y-5 border-e-2 border-border pe-5">
          {!hasCreated && (
            <li className="relative">
              <span className="absolute -end-[26px] top-1 size-3 rounded-full bg-muted-foreground/40 ring-4 ring-card" />
              <p className="text-sm font-medium text-foreground">{actionLabelAr.created}</p>
              <p className="text-xs text-muted-foreground/70">بتاريخ {task.createdAt}</p>
            </li>
          )}
          {log.map((entry) => (
            <li key={entry.id} className="relative">
              <span className={`absolute -end-[26px] top-1 size-3 rounded-full ring-4 ring-card ${DOT_COLOR[entry.action]}`} />
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">{actionLabelAr[entry.action]}</p>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${badgeCls} ${roleConfig[entry.actorRole]?.color ?? 'bg-muted text-muted-foreground'}`}>
                  {(() => { const Icon = roleConfig[entry.actorRole]?.icon; return Icon ? <Icon size={10} /> : null; })()}
                  {roleConfig[entry.actorRole]?.labelAr ?? entry.actorRole}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <User size={11} className="-mt-0.5 ms-1 inline" />
                {entry.actorName}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground/70">{fmt.dateTime(entry.at)}</p>
              {entry.note && (
                <p className="mt-1 rounded-lg bg-muted px-2 py-1 text-xs text-muted-foreground">
                  ملاحظة: {entry.note}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
