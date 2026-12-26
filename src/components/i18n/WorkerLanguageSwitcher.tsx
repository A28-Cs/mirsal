'use client';

// WorkerLanguageSwitcher — a compact globe dropdown shown in the header ONLY
// for field workers. It lets a worker switch away from the Arabic default.
// For every other role the component renders nothing, so the rest of the app
// is untouched.

import { useEffect, useRef, useState } from 'react';
import { Globe, Check } from 'lucide-react';
import { useWorkerLocale } from '@/lib/i18n/useWorkerLocale';
import { WORKER_LOCALES, LOCALE_LABELS } from '@/lib/i18n/worker-dictionary';

export default function WorkerLanguageSwitcher() {
  const { enabled, locale, setLocale } = useWorkerLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click.
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  // Workers only — everyone else sees the app exactly as before.
  if (!enabled) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 p-2 hover:bg-gray-100 rounded-lg transition-colors text-gray-600"
        aria-label="Language"
      >
        <Globe size={20} />
        <span className="text-xs font-medium uppercase">{locale}</span>
      </button>

      {open && (
        <div
          className="absolute end-0 top-full mt-2 w-44 bg-white rounded-xl shadow-xl border p-1.5 animate-slide-in z-40"
          dir="ltr"
        >
          {WORKER_LOCALES.map((loc) => (
            <button
              key={loc}
              type="button"
              onClick={() => {
                setLocale(loc);
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors hover:bg-gray-50 ${
                loc === locale ? 'text-[#A87F50] font-medium' : 'text-gray-700'
              }`}
            >
              <span>{LOCALE_LABELS[loc]}</span>
              {loc === locale && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
