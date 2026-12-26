'use client';

// Reusable pagination — used across long lists (properties, owners, clients,
// support, …).
//
// `usePagination` slices any array client-side and exposes page controls; the
// `<Pagination>` component renders a compact, RTL-friendly, brand-styled pager.
// When a real server-side paginated API lands, the hook can be swapped for a
// cursor/offset fetch without touching the rendering component.

import { useMemo, useState } from 'react';
import { useDirectionalIcons } from './directional-icons';

const GOLD = '#C49A6C';

export function usePagination<T>(items: T[], pageSize = 9) {
  const [rawPage, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));

  // Derive the effective page by clamping to the valid range. This keeps the
  // pager correct when the list shrinks (e.g. after filtering) without calling
  // setState inside an effect (which triggers cascading renders).
  const page = Math.min(Math.max(1, rawPage), totalPages);

  const pageItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, page, pageSize]);

  return {
    page,
    setPage,
    totalPages,
    pageItems,
    total: items.length,
    pageSize,
    rangeStart: items.length === 0 ? 0 : (page - 1) * pageSize + 1,
    rangeEnd: Math.min(page * pageSize, items.length),
  };
}

export default function Pagination({
  page,
  totalPages,
  onChange,
  total,
  rangeStart,
  rangeEnd,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  total?: number;
  rangeStart?: number;
  rangeEnd?: number;
}) {
  const { Prev, Next } = useDirectionalIcons();
  if (totalPages <= 1) return null;

  // Build a compact window of page numbers around the current page.
  const pages: (number | '…')[] = [];
  const push = (n: number | '…') => pages.push(n);
  const window = 1; // pages on each side of current
  const first = 1;
  const last = totalPages;
  push(first);
  if (page - window > first + 1) push('…');
  for (let p = Math.max(first + 1, page - window); p <= Math.min(last - 1, page + window); p++) push(p);
  if (page + window < last - 1) push('…');
  if (last > first) push(last);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-5">
      {typeof total === 'number' && total > 0 && (
        <p className="text-xs text-gray-500 order-2 sm:order-1">
          عرض {rangeStart}–{rangeEnd} من {total}
        </p>
      )}
      <div className="flex items-center gap-1 order-1 sm:order-2">
        <button
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page === 1}
          className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#C49A6C] transition-colors"
          aria-label="الصفحة السابقة"
        >
          <Prev size={16} />
        </button>

        {pages.map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="w-9 h-9 flex items-center justify-center text-gray-400 text-sm">…</span>
          ) : (
            <button
              key={p}
              onClick={() => onChange(p)}
              className={`min-w-9 h-9 px-2 flex items-center justify-center rounded-lg text-sm font-medium transition-colors ${
                p === page ? 'text-white' : 'bg-white text-gray-600 border border-gray-200 hover:border-[#C49A6C]'
              }`}
              style={p === page ? { backgroundColor: GOLD } : undefined}
            >
              {p}
            </button>
          ),
        )}

        <button
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page === totalPages}
          className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#C49A6C] transition-colors"
          aria-label="الصفحة التالية"
        >
          <Next size={16} />
        </button>
      </div>
    </div>
  );
}
