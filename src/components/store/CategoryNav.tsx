'use client';

// CategoryNav — the Store's category filter, restyled from the old
// `.lux-tabs flex-wrap` bar (which stacked awkwardly on mobile) into a
// horizontally-scrolling pill row, matching the reference's own category
// chips (premium-shop-facelift.lovable.app). All six categories stay,
// same ids/labels/order as PRODUCT_CATEGORIES — this component only
// changes how the existing category state is displayed and clicked.

import { PRODUCT_CATEGORIES, type ProductCategory } from '@/lib/store-products';
import { useFormat } from '@/lib/time/useFormat';

export default function CategoryNav({
  value,
  onChange,
  counts,
}: {
  value: ProductCategory | 'all';
  onChange: (category: ProductCategory | 'all') => void;
  /** Product count per category id (including 'all'), for the small count
   *  badge inside each pill. Derived from in-memory `products` by the
   *  caller — no extra API call. */
  counts: Record<string, number>;
}) {
  const fmt = useFormat();
  return (
    <div
      role="tablist"
      aria-label="فئات المنتجات"
      className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {PRODUCT_CATEGORIES.map((c) => {
        const active = value === c.id;
        const count = counts[c.id] ?? 0;
        return (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(c.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
              active
                ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25'
                : 'border-border/70 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            {c.label}
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none ${
                active ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground'
              }`}
            >
              {fmt.number(count)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
