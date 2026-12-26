'use client';

// Free-text multi-value input: type a value, press Enter/`،`/`,` to turn it
// into a removable chip. No existing multi-select component in ui/ fits this
// (SearchableSelect is single-value from a fixed option list) — built for
// entering a company's neighborhood names, where the list has no fixed
// vocabulary to pick from.

import { useState } from 'react';
import { X } from 'lucide-react';
import { badgeCls } from './typography';

export default function ChipInput({
  values,
  onChange,
  placeholder,
  disabled = false,
  className = 'lux-input w-full',
}: {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState('');

  function commit(raw: string) {
    const value = raw.trim();
    if (!value) return;
    if (!values.includes(value)) onChange([...values, value]);
    setDraft('');
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',' || e.key === '،') {
      e.preventDefault();
      commit(draft);
    } else if (e.key === 'Backspace' && !draft && values.length) {
      onChange(values.slice(0, -1));
    }
  }

  function removeAt(index: number) {
    onChange(values.filter((_, i) => i !== index));
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {values.map((v, i) => (
        <span
          key={`${v}-${i}`}
          className={`inline-flex items-center gap-1 rounded-full bg-[#C49A6C]/10 px-2 py-1 text-[#8A6335] ${badgeCls}`}
        >
          {v}
          {!disabled && (
            <button
              type="button"
              onClick={() => removeAt(i)}
              className="text-[#8A6335]/70 hover:text-[#8A6335]"
              aria-label="حذف"
            >
              <X size={12} />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => commit(draft)}
          placeholder={values.length ? '' : placeholder}
          className="min-w-[8ch] flex-1 border-0 bg-transparent p-0 text-sm text-inherit outline-none placeholder:text-gray-400"
        />
      )}
    </div>
  );
}
