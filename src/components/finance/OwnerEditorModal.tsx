'use client';

// OwnerEditorModal — create or edit a partnered owner, from the operator's
// "الملاك الشركاء" section (CompanyOwnersSection).
//
// Owner creation is OPERATOR-EXCLUSIVE (2026-08-20 permission model): this
// modal is the one UI door. Create posts POST /api/users { role: 'owner' } —
// the server stamps User.managedByCompanyId with the calling operator's
// company and provisions the owner's billing shell. Edit patches
// PATCH /api/users/:id, which for an operator session accepts ONLY the
// contact fields + the isActive toggle of an owner its own company manages
// (never role/companyId — enforced server-side).

import { useState } from 'react';
import { X, Loader2, UserPlus, Pencil } from 'lucide-react';
import type { User } from '@/types';
import PhoneInput from '@/components/ui/PhoneInput';
import { modalTitleCls, metaCls } from '@/components/ui/typography';

const GOLD = '#C49A6C';

const inputCls =
  'w-full px-3 py-2.5 rounded-xl border border-[#F0EBE3] bg-[#FAF7F2] text-sm text-[#2B2B2B] focus:outline-none focus:ring-2 focus:ring-[#E5D5C0]';

const ERROR_LABELS: Record<string, string> = {
  email_exists: 'البريد مسجّل مسبقاً',
  owner_creation_operator_only: 'إضافة الملاك متاحة لشركات التشغيل فقط',
  forbidden: 'لا تملك صلاحية تنفيذ هذا الإجراء',
  missing_fields: 'أكمل الحقول المطلوبة',
};

export default function OwnerEditorModal({
  owner,
  onClose,
  onSaved,
}: {
  /** Present = edit mode; absent = create a new owner. */
  owner?: User | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(owner);
  const [name, setName] = useState(owner?.name ?? '');
  const [email, setEmail] = useState(owner?.email ?? '');
  const [phone, setPhone] = useState(owner?.phone ?? '');
  const [isActive, setIsActive] = useState(owner?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !email.trim() || !phone.trim()) {
      setError(ERROR_LABELS.missing_fields);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(isEdit ? `/api/users/${owner!.id}` : '/api/users', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEdit
            ? { name: name.trim(), email: email.trim(), phone: phone.trim(), isActive }
            : { name: name.trim(), email: email.trim(), phone: phone.trim(), role: 'owner' },
        ),
      });
      const body = await res.json();
      if (!res.ok || !body?.ok) {
        setError(ERROR_LABELS[body?.error as string] ?? 'تعذّر حفظ المالك');
        setSaving(false);
        return;
      }
      onSaved();
    } catch {
      setError('حدث خطأ غير متوقع. حاول مرة أخرى.');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-md lg:rounded-2xl rounded-t-2xl max-h-[85vh] overflow-y-auto animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-[#F0EBE3] p-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="lux-icon-chip w-8 h-8">
              {isEdit ? <Pencil size={15} /> : <UserPlus size={15} />}
            </span>
            <h2 className={`${modalTitleCls} text-[#2B2B2B]`}>
              {isEdit ? 'تعديل بيانات المالك' : 'إضافة مالك'}
            </h2>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-[#F3EADF] rounded-lg">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="p-4 space-y-3">
          {!isEdit && (
            <p className={metaCls}>
              يُنشأ حساب المالك مرتبطاً بشركتكم مباشرة، ويرى تقاريره ومالياته الخاصة فقط.
            </p>
          )}
          <label className="block">
            <span className={`${metaCls} block mb-1`}>اسم المالك</span>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block">
            <span className={`${metaCls} block mb-1`}>البريد الإلكتروني</span>
            <input
              className={inputCls}
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <div>
            {/* Not a <label> wrapper: PhoneInput's first child is the country
                picker button, so an implicit-control label would target that
                instead of the number field. htmlFor names it explicitly. */}
            <label htmlFor="owner-phone" className={`${metaCls} block mb-1`}>رقم الجوال</label>
            <PhoneInput id="owner-phone" className={inputCls} value={phone} onChange={setPhone} />
          </div>
          {isEdit && (
            <label className="flex items-center justify-between p-3 rounded-xl border border-[#F0EBE3] bg-[#FAF7F2]">
              <span className="text-sm text-[#2B2B2B]">الحساب نشط</span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-[#C49A6C]"
              />
            </label>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm text-[#9A9A9A] hover:bg-[#F3EADF] rounded-xl"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-60"
              style={{ backgroundColor: GOLD }}
            >
              {saving && <Loader2 size={15} className="animate-spin" />}
              {isEdit ? 'حفظ التعديلات' : 'إضافة المالك'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
