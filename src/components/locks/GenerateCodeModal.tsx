'use client';

// GenerateCodeModal — logic unchanged; chrome restyled to design tokens
// (was literal gray-*/#C49A6C hex) as part of the Smart Lock Management
// Dashboard redesign. Stays z-[95] — it can render stacked above the
// LockDetailDrawer (z-40) when opened from inside it.

import { useState } from 'react';
import { useAppStore } from '@/store';
import { X, Loader2 } from 'lucide-react';
import type { SmartLock, AccessCodeType } from '@/types';
import { modalTitleCls, labelCls } from '@/components/ui/typography';
import { lockInputCls, lockSelectCls, lockButtonCls, lockButtonSecondaryCls, lockIconButtonCls } from './lock-ui';

export default function GenerateCodeModal({ lock, onClose, onDone }: {
  lock: SmartLock; onClose: () => void; onDone: (msg: string) => void;
}) {
  const createAccessCode = useAppStore((s) => s.createAccessCode);
  const [type, setType] = useState<AccessCodeType>('cleaning');
  const [issuedTo, setIssuedTo] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [saving, setSaving] = useState(false);

  const needsWindow = type === 'guest';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const created = await createAccessCode({
      lockId: lock.id,
      type,
      issuedTo: issuedTo.trim() || undefined,
      start: start || undefined,
      end: end || undefined,
    });
    setSaving(false);
    if (created) {
      onDone(`تم توليد الرمز ${created.code}`);
      onClose();
    } else {
      onDone('تعذّر توليد الرمز');
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="surface-card w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-border/60 p-5">
          <h3 className={modalTitleCls}>توليد رمز دخول — {lock.name}</h3>
          <button onClick={onClose} aria-label="إغلاق" className={lockIconButtonCls}><X /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label className={`mb-1.5 block ${labelCls}`}>نوع الرمز</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as AccessCodeType)}
              className={lockSelectCls}
            >
              <option value="guest">ضيف</option>
              <option value="cleaning">عامل نظافة</option>
              <option value="maintenance">فني صيانة</option>
              <option value="master">رمز رئيسي</option>
            </select>
          </div>

          <div>
            <label className={`mb-1.5 block ${labelCls}`}>صادر إلى (اختياري)</label>
            <input
              value={issuedTo}
              onChange={(e) => setIssuedTo(e.target.value)}
              placeholder="اسم الشخص"
              className={lockInputCls}
            />
          </div>

          {needsWindow && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={`mb-1.5 block ${labelCls}`}>من</label>
                <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={lockInputCls} />
              </div>
              <div>
                <label className={`mb-1.5 block ${labelCls}`}>إلى</label>
                <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={lockInputCls} />
              </div>
            </div>
          )}

          <p className="text-xs leading-relaxed text-muted-foreground">
            سيتم توليد رمز PIN من 4 أرقام تلقائياً وتزويده على القفل (محاكاة). لرموز
            النظافة/الصيانة تكون الصلاحية لليوم الحالي، وللرمز الرئيسي صلاحية طويلة.
          </p>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className={`${lockButtonSecondaryCls} flex-1`}>
              إلغاء
            </button>
            <button type="submit" disabled={saving} className={`${lockButtonCls} flex-1`}>
              {saving && <Loader2 className="animate-spin" />}
              {saving ? 'جارٍ التوليد…' : 'توليد الرمز'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
