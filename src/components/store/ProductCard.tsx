'use client';

// ProductCard — one product in the Store's grid, built from the design
// reference's own card anatomy (premium-shop-facelift.lovable.app): a
// media panel where the photo is the primary visual element, a stacked
// category badge, name, description, optional rating, and a footer whose
// price sits opposite a single obvious CTA.
//
// Reading order matches the reference exactly: image → category/badge →
// name → description → rating → price → CTA.
//
// 2026-08-22: the WhatsApp-only CTA (`buildWhatsAppOrderLink`) was replaced
// by an in-app quantity stepper + "أضف إلى الطلب" — orders are now real,
// trackable `Order` rows (see /api/orders) instead of an untracked chat
// message. Shown only to buyer roles (`canOrder`); edit/delete still call
// the same onEdit/onDelete props store/page.tsx wires to api.updateProduct /
// api.deleteProduct.
//
// The rating/discount/out-of-stock branches below read optional fields that
// do NOT exist on the current `Product` type or Prisma model (see
// StoreProductExtras) — with today's data none of them render.

import { Minus, Plus, ShoppingCart, Pencil, Trash2, Star } from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import type { Product } from '@/types';
import { cardTitleCls, metaCls, metricValueCls } from '../ui/typography';
import CategoryGlyph from './CategoryGlyph';
import {
  categoryLabel,
  chipMicroCls,
  chipToneCls,
  storeButtonSmCls,
  storeIconButtonCls,
  storeIconButtonDangerCls,
} from './store-ui';

/**
 * Optional presentation fields the reference's card supports (rating,
 * discount, stock) that have no home in today's Prisma `Product` model.
 * Declared here — not on `types/index.ts` — so the card can render them
 * conditionally without any schema/API change. Nothing in the app populates
 * these today; every branch that reads them is dead code until a future,
 * separately-scoped data change adds the fields for real.
 */
export type StoreProductExtras = {
  rating?: number;
  reviewCount?: number;
  oldPrice?: number;
  inStock?: boolean;
};

export default function ProductCard({
  product,
  canManage,
  canOrder,
  qtyInCart = 0,
  onQtyChange,
  onEdit,
  onDelete,
}: {
  product: Product & StoreProductExtras;
  canManage: boolean;
  /** May this viewer add the product to a Store order request? */
  canOrder?: boolean;
  /** Current quantity already staged in the cart for this product. */
  qtyInCart?: number;
  onQtyChange?: (qty: number) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const fmt = useFormat();

  const hasDiscount = product.oldPrice != null && product.oldPrice > product.price;
  const discountPct = hasDiscount
    ? Math.round(((product.oldPrice! - product.price) / product.oldPrice!) * 100)
    : null;
  const outOfStock = product.inStock === false;

  return (
    <article className="surface-card surface-card-hover group flex flex-col overflow-hidden">
      {/* Media panel — the product photo is the card's primary visual
          element. Falls back to the admin-picked emoji, then a
          category-icon placeholder on a soft gold wash. */}
      <div className="relative aspect-[4/3] shrink-0 overflow-hidden bg-secondary/40">
        {product.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- arbitrary admin-provided URL, not a static asset
          <img
            src={product.image}
            alt={product.nameAr}
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <div
            className="flex size-full items-center justify-center"
            style={{
              backgroundImage:
                'radial-gradient(circle at 30% 22%, var(--card), var(--secondary) 70%),' +
                'radial-gradient(color-mix(in oklab, var(--primary) 18%, transparent) 1px, transparent 1px)',
              backgroundSize: 'auto, 14px 14px',
            }}
          >
            {product.emoji ? (
              <span className="text-6xl transition-transform duration-500 group-hover:scale-110" aria-hidden>
                {product.emoji}
              </span>
            ) : (
              <CategoryGlyph
                category={product.category}
                size={44}
                strokeWidth={1.5}
                className="text-primary transition-transform duration-500 group-hover:scale-110"
              />
            )}
          </div>
        )}

        {/* Badges — category always, discount only when the (currently
            unpopulated) oldPrice field says so. */}
        <div className="absolute start-3 top-3 flex flex-col items-start gap-1.5">
          <span className="rounded-full bg-background/85 px-2.5 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur">
            {categoryLabel(product.category)}
          </span>
          {hasDiscount && (
            <span className={`${chipMicroCls} ${chipToneCls.danger}`}>
              خصم {fmt.number(discountPct!)}٪
            </span>
          )}
        </div>

        {/* Out-of-stock overlay — dead branch with today's data (no product
            sets inStock: false), kept ready for when that field exists. */}
        {outOfStock && (
          <div className="absolute inset-0 grid place-items-center bg-background/65 backdrop-blur-[2px]">
            <span className="rounded-full bg-card px-4 py-1.5 text-xs font-medium text-muted-foreground shadow-sm">
              غير متوفر حالياً
            </span>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="min-w-0">
          <h3 className={`truncate ${cardTitleCls} text-foreground`}>{product.nameAr}</h3>
          {product.description && (
            <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
              {product.description}
            </p>
          )}
        </div>

        {product.rating != null && (
          <div className={`flex items-center gap-1.5 ${metaCls}`}>
            <Star className="size-3.5 fill-primary text-primary" />
            <span className="font-medium text-foreground">{fmt.number(product.rating)}</span>
            {product.reviewCount != null && <span>({fmt.number(product.reviewCount)} تقييم)</span>}
          </div>
        )}

        {/* Footer — price on one side, manage actions + CTA on the other. */}
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/60 pt-4">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className={`${metricValueCls} text-primary tabular-nums`}>{fmt.number(product.price)}</span>
              <span className={metaCls}>ريال</span>
              {hasDiscount && (
                <span className={`${metaCls} line-through`}>{fmt.number(product.oldPrice!)}</span>
              )}
            </div>
            {product.unit && <div className={`mt-0.5 ${metaCls}`}>{product.unit}</div>}
          </div>

          {/* edit / delete — admin only (the catalogue is admin-managed). */}
          {canManage && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onEdit}
                className={storeIconButtonCls}
                aria-label="تعديل المنتج"
                title="تعديل"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                onClick={onDelete}
                className={storeIconButtonDangerCls}
                aria-label="حذف المنتج"
                title="حذف"
              >
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </div>

        {/* Add-to-order — quantity stepper + CTA, staged into the page's
            cart (no per-product API call yet; the whole cart is submitted
            together as one Order via CartBar). */}
        {canOrder && (
          qtyInCart > 0 ? (
            <div className="flex items-center gap-2">
              <div className="flex flex-1 items-center justify-between rounded-full border border-border/70 bg-secondary/40 px-1 py-1">
                <button
                  type="button"
                  onClick={() => onQtyChange?.(qtyInCart - 1)}
                  className={storeIconButtonCls}
                  aria-label="إنقاص الكمية"
                >
                  <Minus size={15} />
                </button>
                <span className="min-w-8 text-center text-sm font-semibold tabular-nums text-foreground">
                  {fmt.number(qtyInCart)}
                </span>
                <button
                  type="button"
                  onClick={() => onQtyChange?.(qtyInCart + 1)}
                  className={storeIconButtonCls}
                  aria-label="زيادة الكمية"
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onQtyChange?.(1)}
              className={`${storeButtonSmCls} w-full`}
            >
              <ShoppingCart size={15} />
              أضف إلى الطلب
            </button>
          )
        )}
      </div>
    </article>
  );
}
