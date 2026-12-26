'use client';

// ChecklistBuilder — used inside the "create task" form so the operating
// company can define a quality checklist (a list of things the worker must do
// and confirm). Each entry becomes a ChecklistItem the worker ticks off later.

import { useState } from 'react';
import { Plus, X, ListChecks } from 'lucide-react';
import { ChecklistItem } from '@/types';

export default function ChecklistBuilder({
  items,
  onChange,
}: {
  items: ChecklistItem[];
  onChange: (items: ChecklistItem[]) => void;
}) {
  const [draft, setDraft] = useState('');

  const add = () => {
    const label = draft.trim();
    if (!label) return;
    const item: ChecklistItem = {
      id: `cl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      label,
      done: false,
    };
    onChange([...items, item]);
    setDraft('');
  };

  const remove = (id: string) => onChange(items.filter((i) => i.id !== id));

  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-1.5">
        <ListChecks size={15} style={{ color: '#C49A6C' }} /> قائمة التحقق (اختيارية)
      </label>
      <p className="text-xs text-gray-400 mb-2">
        أضف بنوداً يؤكد العامل إنجازها قبل إغلاق المهمة لرفع جودة العمل.
      </p>

      {items.length > 0 && (
        <ul className="space-y-1.5 mb-2">
          {items.map((item, idx) => (
            <li
              key={item.id}
              className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2"
            >
              <span className="text-xs text-gray-400 w-5 shrink-0">{idx + 1}.</span>
              <span className="text-sm text-gray-700 flex-1">{item.label}</span>
              <button
                type="button"
                onClick={() => remove(item.id)}
                className="p-1 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded shrink-0"
                aria-label="حذف"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder="مثال: تنظيف الحمام وتعقيمه"
          className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          className="flex items-center gap-1 px-3 py-2 bg-[#C49A6C] text-white rounded-lg text-sm font-medium hover:bg-[#A87F50] transition-colors disabled:opacity-50"
        >
          <Plus size={16} /> إضافة
        </button>
      </div>
    </div>
  );
}
