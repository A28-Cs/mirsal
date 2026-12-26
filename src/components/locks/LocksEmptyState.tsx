'use client';

// LocksEmptyState — two distinct empty states: genuinely no locks yet
// (offers "إضافة أول قفل") vs. search/filters that matched nothing (offers
// to clear them). A dashed-border `.surface-card` sibling, so an empty grid
// still reads as part of the same stack of surfaces rather than a hole.

import { Lock, SearchX, Plus } from 'lucide-react';
import { lockButtonCls, lockButtonSecondaryCls } from './lock-ui';
import { metaCls } from '../ui/typography';

export default function LocksEmptyState({
  kind,
  onAddLock,
  onClearFilters,
}: {
  kind: 'noLocks' | 'noMatches';
  onAddLock?: () => void;
  onClearFilters?: () => void;
}) {
  const Icon = kind === 'noLocks' ? Lock : SearchX;
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed border-border/70 bg-card/40 p-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-secondary/70 text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <p className="text-base font-semibold">
        {kind === 'noLocks' ? 'لا توجد أقفال ذكية مرتبطة بالوحدات بعد.' : 'لا توجد نتائج مطابقة للفلتر الحالي'}
      </p>
      <p className={metaCls}>
        {kind === 'noLocks' ? 'ابدأ بربط أول قفل ذكي بإحدى الوحدات.' : 'جرّب تعديل البحث أو الفلاتر المستخدمة.'}
      </p>
      {kind === 'noLocks' && onAddLock ? (
        <button type="button" onClick={onAddLock} className={`${lockButtonCls} mt-1`}>
          <Plus /> إضافة أول قفل
        </button>
      ) : kind === 'noMatches' && onClearFilters ? (
        <button type="button" onClick={onClearFilters} className={`${lockButtonSecondaryCls} mt-1`}>
          مسح الفلاتر
        </button>
      ) : null}
    </div>
  );
}
