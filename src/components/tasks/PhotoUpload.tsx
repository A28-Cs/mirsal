'use client';

import { useRef, useState } from 'react';
import { Camera, X, Loader2 } from 'lucide-react';
import { labelCls } from '../ui/typography';

/**
 * A self-contained photo picker that converts selected images into compressed
 * data-URLs. Because the whole app persists to localStorage (no backend),
 * images are stored inline as data-URLs — so we down-scale them first to keep
 * the persisted payload small.
 */
export default function PhotoUpload({
  value,
  onChange,
  label,
  max = 4,
  compact = false,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  label?: string;
  max?: number;
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const remaining = Math.max(0, max - value.length);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const picked = Array.from(files).slice(0, remaining);
      const encoded = await Promise.all(picked.map((f) => compressToDataUrl(f)));
      onChange([...value, ...encoded.filter(Boolean) as string[]]);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const removeAt = (idx: number) => {
    onChange(value.filter((_, i) => i !== idx));
  };

  return (
    <div>
      {label && <label className={`block ${labelCls} text-gray-700 mb-2`}>{label}</label>}

      <div className="flex flex-wrap gap-2">
        {value.map((src, idx) => (
          <div key={idx} className="relative group">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`صورة ${idx + 1}`}
              className={`object-cover rounded-lg border border-gray-200 ${compact ? 'w-16 h-16' : 'w-20 h-20'}`}
            />
            <button
              type="button"
              onClick={() => removeAt(idx)}
              className="absolute -top-1.5 -start-1.5 bg-red-500 text-white rounded-full p-0.5 opacity-90 hover:opacity-100 shadow"
              aria-label="حذف الصورة"
            >
              <X size={12} />
            </button>
          </div>
        ))}

        {remaining > 0 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className={`flex flex-col items-center justify-center gap-1 border-2 border-dashed border-gray-200 rounded-lg text-gray-400 hover:border-[#C49A6C] hover:text-[#C49A6C] transition-colors disabled:opacity-50 ${compact ? 'w-16 h-16' : 'w-20 h-20'}`}
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
            <span className="text-xs">{busy ? '...' : 'إضافة'}</span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        capture="environment"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      {value.length > 0 && (
        <p className="text-xs text-gray-400 mt-1">{value.length} / {max} صور</p>
      )}
    </div>
  );
}

/**
 * Read an image File, draw it onto a canvas scaled to a max edge, and return a
 * JPEG data-URL. Keeps persisted images small enough for localStorage.
 */
function compressToDataUrl(file: File, maxEdge = 1024, quality = 0.7): Promise<string | null> {
  return new Promise((resolve) => {
    if (!file.type.startsWith('image/')) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      img.src = reader.result as string;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}
