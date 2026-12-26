'use client';

// TasksEmptyState — two distinct empty states: genuinely no tasks yet
// (offers a create-task link, gated by the same `canCreateTasks` the page's
// own "مهمة جديدة" button uses) vs. filters/search that matched nothing
// (offers to clear them). Previously the board just printed "لا توجد مهام
// هنا" per empty column with no distinction and no way back.

import { ClipboardList, SearchX } from 'lucide-react';
import Link from 'next/link';
import { taskButtonCls, taskButtonOutlineCls } from './task-ui';
import { emptyStateCls, sectionTitleCls } from '../ui/typography';
import type { TranslationKey } from '@/lib/i18n/worker-dictionary';

export default function TasksEmptyState({
  kind,
  canCreate,
  onClearFilters,
  t,
}: {
  kind: 'noTasks' | 'noMatches';
  canCreate: boolean;
  onClearFilters: () => void;
  t: (key: TranslationKey) => string;
}) {
  const Icon = kind === 'noTasks' ? ClipboardList : SearchX;
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed p-10 text-center">
      <Icon size={28} className="text-muted-foreground/60" />
      <p className={sectionTitleCls}>{kind === 'noTasks' ? t('tasks.empty') : t('tasks.emptyFiltered')}</p>
      <p className={emptyStateCls}>
        {kind === 'noTasks'
          ? 'ابدأ بإنشاء أول مهمة تشغيلية لهذا الفريق.'
          : 'جرّب تعديل البحث أو الفلاتر المستخدمة.'}
      </p>
      {kind === 'noTasks' && canCreate ? (
        <Link href="/tasks/new" className={taskButtonCls}>{t('tasks.new')}</Link>
      ) : kind === 'noMatches' ? (
        <button type="button" onClick={onClearFilters} className={taskButtonOutlineCls}>
          {t('tasks.clearFilters')}
        </button>
      ) : null}
    </div>
  );
}
