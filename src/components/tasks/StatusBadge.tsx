'use client';

// StatusBadge — per-status pill (icon + label) for the Operational Task
// Workspace (board/list/table/drawer). Deliberately separate from
// `taskStatusConfig` in lib/config.ts, which the rest of the app (dashboard,
// maintenance, property detail, OperationalCalendar, …) still reads for its
// own single-shared-color badge — see taskStatusAccent's doc comment. An
// optional "متأخرة" chip renders alongside as its own element (never
// replacing the status), since a task can be overdue in any non-terminal
// status and the two facts should stay visually distinct.

import { AlertTriangle } from 'lucide-react';
import { TaskStatus } from '@/types';
import { taskStatusAccent } from '@/lib/config';
import { STATUS_KEY } from '@/lib/tasks/derive';
import { useWorkerLocale } from '@/lib/i18n/useWorkerLocale';
import { badgeCls } from '@/components/ui/typography';

export default function StatusBadge({
  status,
  overdue = false,
  className = '',
}: {
  status: TaskStatus;
  overdue?: boolean;
  className?: string;
}) {
  const { t } = useWorkerLocale();
  const accent = taskStatusAccent[status];
  const Icon = accent.icon;

  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${badgeCls} ${accent.chip}`}>
        <Icon size={12} />
        {t(STATUS_KEY[status])}
      </span>
      {overdue && (
        <span className={`inline-flex items-center gap-1 rounded-full border border-destructive/25 bg-destructive/10 px-2 py-0.5 text-destructive ${badgeCls}`}>
          <AlertTriangle size={12} />
          {t('tasks.overdue')}
        </span>
      )}
    </span>
  );
}
