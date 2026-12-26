'use client';

// TaskTable — the compact, high-density third view. Same `rows` as the board
// and list views. Deliberately keeps the row action to a single "فتح" button
// (opens TaskDetailsDrawer, which carries the full action bar) rather than
// cramming the whole action bar into a table cell.

import { ExternalLink } from 'lucide-react';
import { TaskCategory } from '@/types';
import { resolveTaskCategory } from '@/lib/config';
import { DecoratedTask } from '@/lib/tasks/derive';
import StatusBadge from './StatusBadge';
import { taskButtonOutlineSmCls } from './task-ui';
import { tableHeadCls, tableCellCls, emptyStateCls, badgeCls } from '../ui/typography';
import { useFormat } from '@/lib/time/useFormat';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

export default function TaskTable({
  rows,
  taskCategories,
  t,
  onOpenDetail,
}: {
  rows: DecoratedTask[];
  taskCategories: TaskCategory[];
  t: (key: TranslationKey) => string;
  onOpenDetail: (taskId: string) => void;
}) {
  const fmt = useFormat();

  if (rows.length === 0) {
    return (
      <p className={`rounded-2xl border border-dashed p-6 text-center ${emptyStateCls}`}>لا توجد مهام هنا</p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
      <table className="w-full min-w-[820px] border-collapse">
        <thead>
          <tr className="border-b bg-surface">
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>عنوان المهمة</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>النوع</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>{t('tasks.filter.status')}</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>الوحدة</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>{t('tasks.filter.assignee')}</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>الموعد</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`}>{t('tasks.updatedAt')}</th>
            <th className={`px-4 py-3 text-start ${tableHeadCls}`} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const category = resolveTaskCategory(row.task.type, taskCategories);
            return (
              <tr
                key={row.task.id}
                onClick={() => onOpenDetail(row.task.id)}
                className="cursor-pointer border-b last:border-0 hover:bg-muted/50"
              >
                <td className={`max-w-[220px] truncate px-4 py-3 font-medium ${tableCellCls}`}>{row.task.title}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 ${badgeCls} ${category.bg} ${category.text}`}>{category.labelAr}</span>
                </td>
                <td className="px-4 py-3"><StatusBadge status={row.task.status} overdue={row.overdue} /></td>
                <td className={`px-4 py-3 ${tableCellCls} text-muted-foreground`}>{row.unit?.unitNumber ?? '—'}</td>
                <td className={`px-4 py-3 ${tableCellCls} text-muted-foreground`}>
                  {row.assignee ? (row.assignee.companyName ?? row.assignee.name) : t('tasks.filter.unassigned')}
                </td>
                <td className={`px-4 py-3 ${tableCellCls} ${row.overdue ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
                  {fmt.dateShort(row.task.scheduledDate)}
                </td>
                <td className={`px-4 py-3 ${tableCellCls} text-muted-foreground`}>{fmt.relative(row.updatedAt)}</td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onOpenDetail(row.task.id); }}
                    className={taskButtonOutlineSmCls}
                  >
                    <ExternalLink /> {t('tasks.details')}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
