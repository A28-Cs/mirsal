'use client';

/**
 * Hero "رمز دخول جديد" entry point: a lock-picker step, then hands off to the
 * existing GenerateCodeModal (which already expects a target lock). Logic
 * unchanged from the pre-redesign version; chrome restyled to design tokens.
 */

import { useMemo, useState } from 'react';
import { X, KeyRound } from 'lucide-react';
import { useAppStore } from '@/store';
import SearchableSelect from '@/components/ui/SearchableSelect';
import GenerateCodeModal from './GenerateCodeModal';
import { providerLabel, unitCode } from '@/lib/locks/display';
import { modalTitleCls } from '@/components/ui/typography';
import { lockIconButtonCls } from './lock-ui';
import type { SmartLock } from '@/types';

export default function GenerateCodeFlow({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const smartLocks = useAppStore((s) => s.smartLocks);
  const units = useAppStore((s) => s.units);

  const [lockId, setLockId] = useState('');

  const options = useMemo(
    () =>
      smartLocks.map((l) => ({
        value: l.id,
        label: `${unitCode(l, units)} — ${l.name}`,
        hint: providerLabel[l.provider],
      })),
    [smartLocks, units],
  );

  const selectedLock: SmartLock | undefined = smartLocks.find((l) => l.id === lockId);

  if (selectedLock) {
    return <GenerateCodeModal lock={selectedLock} onClose={onClose} onDone={onDone} />;
  }

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="surface-card w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-border/60 p-5">
          <h3 className={`flex items-center gap-2 ${modalTitleCls}`}>
            <KeyRound className="size-4 text-primary" /> اختر القفل
          </h3>
          <button onClick={onClose} aria-label="إغلاق" className={lockIconButtonCls}><X /></button>
        </div>
        <div className="space-y-4 p-5">
          <SearchableSelect
            options={options}
            value={lockId}
            onChange={setLockId}
            placeholder="اختر قفلاً"
            searchPlaceholder="ابحث عن قفل"
            emptyText="لا توجد أقفال متاحة"
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            اختر القفل الذي تريد توليد رمز دخول مؤقت له.
          </p>
        </div>
      </div>
    </div>
  );
}
