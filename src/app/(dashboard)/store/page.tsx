'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ShoppingBag,
  ClipboardList,
  Plus,
  Pencil,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '@/store';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import PhotoUpload from '@/components/tasks/PhotoUpload';
import { PRODUCT_CATEGORIES, type ProductCategory } from '@/lib/store-products';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import type { Product } from '@/types';
import { cardTitleCls, labelCls, modalTitleCls, buttonCls, pageSubtitleCls, pageTitleSmCls } from '@/components/ui/typography';
import ProductCard from '@/components/store/ProductCard';
import CategoryGlyph from '@/components/store/CategoryGlyph';
import CategoryNav from '@/components/store/CategoryNav';
import ProductSkeleton from '@/components/store/ProductSkeleton';
import CartBar, { type CartLine } from '@/components/store/CartBar';
import OrdersPanel from '@/components/store/OrdersPanel';
import { EMOJI_PALETTE, storeButtonCls } from '@/components/store/store-ui';

/** Roles that may place a Store order request (see api-permissions 'orders'). */
const BUYER_ROLES = ['operator', 'cleaning_supervisor', 'cleaning_worker'];

const GOLD = '#C49A6C';

/**
 * Store (المتجر) — Screen 8.
 *
 * A real, shared catalog (`/api/products`, Prisma `Product`) — the same
 * backend the mobile app already reads/writes, so a product listed on one
 * platform shows up on the other.
 *
 * 2026-08-24: the supplier role was removed platform-wide — the catalogue is
 * now ADMIN-MANAGED («المتجر من مسؤوليات الادمين»). Managing it (add / edit /
 * delete) is restricted server-side to admins only (api-permissions
 * 'products'/'products/[id]'); every other role gets a browse + order view.
 *
 * Visual redesign (premium-shop-facelift.lovable.app direction): the page
 * shell, product card and category filter were rebuilt on the same warm
 * `.store-theme` surface system the Smart Lock Management dashboard uses
 * (globals.css aliases `.store-theme` onto `.locks-theme`'s rules) — none
 * of the state, handlers, filtering, pagination, or API calls below changed.
 */
function StorePageContent() {
  const { currentUser } = useAppStore();
  const fmt = useFormat();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ProductCategory | 'all'>('all');
  const [modal, setModal] = useState<{ mode: 'add' } | { mode: 'edit'; product: Product } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Product | null>(null);

  const [tab, setTab] = useState<'products' | 'orders'>('products');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0);

  const canOrder = Boolean(currentUser && BUYER_ROLES.includes(currentUser.role));
  const isAdmin = currentUser?.role === 'admin';

  const setQty = (productId: string, qty: number) => {
    setCart((prev) =>
      qty <= 0
        ? Object.fromEntries(Object.entries(prev).filter(([id]) => id !== productId))
        : { ...prev, [productId]: qty },
    );
  };

  const cartLines: CartLine[] = useMemo(
    () =>
      Object.entries(cart)
        .map(([productId, qty]) => {
          const product = products.find((p) => p.id === productId);
          return product ? { product, qty } : null;
        })
        .filter((l): l is CartLine => l !== null),
    [cart, products],
  );

  const handleOrderSubmitted = () => {
    setCart({});
    setTab('orders');
    setOrdersRefreshKey((k) => k + 1);
  };

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setProducts(await api.getProducts());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'تعذّر تحميل المتجر');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCategory = category === 'all' || p.category === category;
      const matchesQuery =
        !q || p.nameAr.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [products, query, category]);

  const { page, setPage, totalPages, pageItems } = usePagination(filtered, 9);

  // Quick catalog stats shown as a strip under the header — gives the page a
  // sense of scale instead of dropping straight into the grid.
  const categoryCount = new Set(products.map((p) => p.category)).size;

  // Per-category counts for CategoryNav's pill badges. Counted against the
  // *query-filtered* set (not the category-filtered one) so switching
  // categories shows how many results each tab actually has for the current
  // search — matches what clicking that tab will reveal, avoiding the
  // count/filter desync a naive "count against `products`" would produce.
  const categoryCounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const searched = q
      ? products.filter((p) => p.nameAr.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
      : products;
    const counts: Record<string, number> = { all: searched.length };
    for (const c of PRODUCT_CATEGORIES) {
      if (c.id === 'all') continue;
      counts[c.id] = searched.filter((p) => p.category === c.id).length;
    }
    return counts;
  }, [products, query]);

  const handleSaved = (product: Product, isEdit: boolean) => {
    setProducts((prev) =>
      isEdit ? prev.map((p) => (p.id === product.id ? product : p)) : [product, ...prev],
    );
    setModal(null);
    if (!isEdit) setPage(1);
  };

  const handleDeleted = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
    setConfirmDelete(null);
  };

  return (
    // Negative margins cancel the dashboard shell's own content padding
    // (`p-4 lg:p-6` on its <main>, see (dashboard)/layout.tsx) so this
    // header can span edge-to-edge, matching the tasks/locks redesigns.
    <div className="store-theme -m-4 min-h-screen bg-background lg:-m-6">
      <header className="border-b border-border/60 bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md shadow-primary/25">
              <ShoppingBag className="size-5" />
            </div>
            <div>
              <h1 className={pageTitleSmCls}>المتجر</h1>
              <p className={`mt-0.5 ${pageSubtitleCls}`}>
                تصفّح مستلزمات التشغيل واطلب ما تحتاجه — طلب بدون دفع إلكتروني، تتابعه الإدارة.
              </p>
            </div>
          </div>
          {tab === 'products' && isAdmin && (
            <button type="button" onClick={() => setModal({ mode: 'add' })} className={storeButtonCls}>
              <Plus size={18} />
              إضافة منتج
            </button>
          )}
        </div>
        <div className="mx-auto flex max-w-6xl gap-2 px-6 pb-4">
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
              tab === 'products'
                ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25'
                : 'border-border/70 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShoppingBag size={15} />
            المنتجات
          </button>
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
              tab === 'orders'
                ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25'
                : 'border-border/70 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <ClipboardList size={15} />
            الطلبات
          </button>
        </div>
      </header>

      <main className={`mx-auto max-w-6xl space-y-6 px-6 py-8 ${cartLines.length > 0 && tab === 'products' ? 'pb-24' : ''}`}>
        {tab === 'orders' ? (
          <OrdersPanel isAdmin={isAdmin} currentUserId={currentUser?.id} refreshKey={ordersRefreshKey} />
        ) : loading ? (
          <ProductSkeleton />
        ) : (
          <>
            {/* Quick catalog stats */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="surface-card p-4 text-center">
                <div className="text-2xl font-bold tabular-nums text-primary">{fmt.number(products.length)}</div>
                <div className="mt-1 text-xs text-muted-foreground">إجمالي المنتجات</div>
              </div>
              <div className="surface-card p-4 text-center">
                <div className="text-2xl font-bold tabular-nums text-primary">{fmt.number(categoryCount)}</div>
                <div className="mt-1 text-xs text-muted-foreground">فئة منتجات</div>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search size={18} className="pointer-events-none absolute top-1/2 -translate-y-1/2 end-3.5 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setPage(1); }}
                placeholder="ابحث عن منتج…"
                className="flex h-11 w-full rounded-full border border-border/70 bg-secondary/40 ps-4 pe-11 text-sm shadow-sm transition-colors placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:border-primary/50 focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            <CategoryNav value={category} onChange={(c) => { setCategory(c); setPage(1); }} counts={categoryCounts} />

            {/* Product grid */}
            {loadError ? (
              <div className="surface-card p-10 text-center text-destructive">{loadError}</div>
            ) : pageItems.length === 0 ? (
              <div className="surface-card p-10 text-center text-muted-foreground">
                لا توجد منتجات مطابقة لبحثك.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {pageItems.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    canManage={isAdmin}
                    canOrder={canOrder}
                    qtyInCart={cart[product.id] ?? 0}
                    onQtyChange={(qty) => setQty(product.id, qty)}
                    onEdit={() => setModal({ mode: 'edit', product })}
                    onDelete={() => setConfirmDelete(product)}
                  />
                ))}
              </div>
            )}

            <Pagination page={page} totalPages={totalPages} onChange={setPage} />
          </>
        )}
      </main>

      {tab === 'products' && (
        <CartBar lines={cartLines} onQtyChange={setQty} onSubmitted={handleOrderSubmitted} />
      )}

      {modal && (
        <ProductFormModal
          initial={modal.mode === 'edit' ? modal.product : undefined}
          onClose={() => setModal(null)}
          onSaved={(p) => handleSaved(p, modal.mode === 'edit')}
        />
      )}

      {confirmDelete && (
        <ConfirmDeleteModal
          product={confirmDelete}
          onCancel={() => setConfirmDelete(null)}
          onDeleted={() => handleDeleted(confirmDelete.id)}
        />
      )}
    </div>
  );
}

/**
 * Product form modal — used for both **add** (no `initial`) and **edit**
 * (pre-filled from `initial`). Persists straight to `/api/products` (POST) or
 * `/api/products/:id` (PATCH) — the same endpoints the mobile app uses.
 */
function ProductFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial?: Product;
  onClose: () => void;
  onSaved: (product: Product) => void;
}) {
  const isEdit = Boolean(initial);
  const categories = PRODUCT_CATEGORIES.filter((c) => c.id !== 'all') as {
    id: ProductCategory;
    label: string;
  }[];

  const [name, setName] = useState(initial?.nameAr ?? '');
  const [categoryId, setCategoryId] = useState<ProductCategory>(
    (initial?.category as ProductCategory) ?? categories[0].id,
  );
  const [description, setDescription] = useState(initial?.description ?? '');
  const [price, setPrice] = useState(initial ? String(initial.price) : '');
  const [unit, setUnit] = useState(initial?.unit ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '');
  const [image, setImage] = useState(initial?.image ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const fmt = useFormat();

  const submit = async () => {
    const trimmedName = name.trim();
    const priceNum = Number(price);
    if (!trimmedName) {
      setError('أدخل اسم المنتج');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError('أدخل سعراً صالحاً');
      return;
    }
    setSaving(true);
    setError('');
    const body = {
      nameAr: trimmedName,
      category: categoryId,
      price: priceNum,
      unit: unit.trim() || 'قطعة',
      description: description.trim(),
      emoji: emoji || undefined,
      image: image.trim() || undefined,
    };
    try {
      const saved = isEdit
        ? await api.updateProduct(initial!.id, body)
        : await api.createProduct(body);
      onSaved(saved);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(msg === 'forbidden' ? 'ليست لديك صلاحية تعديل هذا المنتج.' : msg || 'تعذّر حفظ المنتج');
    } finally {
      setSaving(false);
    }
  };

  const selectedCategory = categories.find((c) => c.id === categoryId);

  return (
    <CreateModalShell
      icon={<ShoppingBag size={19} />}
      title={isEdit ? 'تعديل المنتج' : 'إضافة منتج جديد'}
      subtitle={isEdit ? 'حدّث بيانات المنتج في المتجر' : 'أضِف منتجاً جديداً إلى المتجر'}
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      actions={
        <PrimaryAction disabled={saving}>
          {saving ? <Loader2 size={18} className="animate-spin" /> : isEdit ? <Pencil size={18} /> : <Plus size={18} />}
          <span>{isEdit ? 'حفظ التعديلات' : 'إضافة المنتج'}</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center gap-3">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl"
              style={{ background: '#fff', border: `1px solid ${GOLD}33` }}
            >
              {image.trim() ? (
                // eslint-disable-next-line @next/next/no-img-element -- live preview of an arbitrary URL
                <img src={image.trim()} alt="" className="h-full w-full object-cover" />
              ) : emoji ? (
                <span className="text-3xl" aria-hidden>{emoji}</span>
              ) : (
                <CategoryGlyph category={categoryId} size={24} style={{ color: GOLD }} />
              )}
            </div>
            <div className="min-w-0">
              <div className={`truncate ${cardTitleCls} text-[#2B2B2B]`}>{name.trim() || 'اسم المنتج'}</div>
              <div className="text-xs text-[#6E6E6E]">{selectedCategory?.label}</div>
            </div>
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6E6E]">السعر</span>
              <span className="font-medium text-[#2B2B2B]">{price ? `${fmt.number(Number(price))} ريال` : '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6E6E]">الوحدة</span>
              <span className="font-medium text-[#2B2B2B]">{unit.trim() || 'قطعة'}</span>
            </div>
          </div>
        </PreviewCard>
      }
    >
          <FormSection n={1} title="بيانات المنتج">
          <div>
            <label className={`mb-1.5 block text-[#6E6E6E] ${labelCls}`}>اسم المنتج *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: قفل ذكي VIORA"
              className="lux-input w-full px-3.5 py-2.5"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={`mb-1.5 block text-[#2B2B2B] ${labelCls}`}>الفئة</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value as ProductCategory)}
                className="lux-input w-full px-3.5 py-2.5"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={`mb-1.5 block text-[#2B2B2B] ${labelCls}`}>السعر (ريال) *</label>
              <input
                type="number"
                min={0}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0"
                className="lux-input w-full px-3.5 py-2.5"
              />
            </div>
          </div>

          <div>
            <label className={`mb-1.5 block text-[#2B2B2B] ${labelCls}`}>الوحدة (اختياري)</label>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="مثال: قطعة / طقم"
              className="lux-input w-full px-3.5 py-2.5"
            />
          </div>

          <div>
            <label className={`mb-1.5 block text-[#2B2B2B] ${labelCls}`}>الوصف (اختياري)</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="وصف مختصر للمنتج…"
              className="lux-input w-full resize-none px-3.5 py-2.5"
            />
          </div>

          </FormSection>

          <FormSection n={2} title="الرمز والصورة">
          {/* emoji picker — الرمز/اللوجو الذي يعكس شكل المنتج */}
          <div>
            <label className={`mb-1.5 block text-[#6E6E6E] ${labelCls}`}>
              اختر رمز/شعار المنتج
            </label>
            <div className="space-y-3 rounded-2xl border border-[#EAE3D8] p-3">
              {EMOJI_PALETTE.map((group) => (
                <div key={group.label}>
                  <div className="mb-1 text-xs text-[#6E6E6E]">{group.label}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.emojis.map((em) => (
                      <button
                        key={`${group.label}-${em}`}
                        type="button"
                        onClick={() => setEmoji(emoji === em ? '' : em)}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg text-xl transition-colors ${
                          emoji === em ? 'ring-2 ring-offset-1' : 'hover:bg-[#F0EBE3]'
                        }`}
                        style={emoji === em ? { background: `${GOLD}22` } : undefined}
                        aria-label={`اختر الرمز ${em}`}
                      >
                        <span aria-hidden>{em}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-1 text-xs text-[#9A9A9A]">اضغط على الرمز المختار مرة أخرى لإلغائه.</p>
          </div>

          <div>
            <label className={`mb-1.5 block text-[#2B2B2B] ${labelCls}`}>صورة المنتج (اختياري)</label>
            <PhotoUpload
              value={image ? [image] : []}
              onChange={(next) => setImage(next[0] ?? '')}
              max={1}
            />
            <p className="mt-1 text-xs text-[#9A9A9A]">اتركها فارغة لعرض الرمز المختار أعلاه بدلاً من صورة.</p>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>
          )}
          </FormSection>
    </CreateModalShell>
  );
}

/** Confirmation dialog before permanently removing a product from the catalog. */
function ConfirmDeleteModal({
  product,
  onCancel,
  onDeleted,
}: {
  product: Product;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    setDeleting(true);
    setError('');
    try {
      await api.deleteProduct(product.id);
      onDeleted();
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(msg === 'forbidden' ? 'ليست لديك صلاحية حذف هذا المنتج.' : msg || 'تعذّر حذف المنتج');
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onCancel}
    >
      <div
        className="lux-card w-full max-w-sm p-6 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50">
          <Trash2 size={24} className="text-[#C0392B]" />
        </div>
        <h2 className={`mt-4 ${modalTitleCls} text-[#2B2B2B]`}>حذف المنتج؟</h2>
        <p className="mt-2 text-sm text-[#6E6E6E]">
          سيتم حذف <span className="font-semibold text-[#2B2B2B]">{product.nameAr}</span> من المتجر. لا يمكن التراجع عن هذا الإجراء.
        </p>
        {error && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>
        )}
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className={`rounded-xl border border-[#EAE3D8] px-4 py-2.5 text-[#6E6E6E] transition-colors hover:bg-[#F0EBE3] disabled:opacity-50 ${buttonCls}`}
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={deleting}
            className={`inline-flex items-center gap-2 rounded-xl bg-[#C0392B] px-4 py-2.5 text-white transition-opacity hover:opacity-90 disabled:opacity-60 ${buttonCls}`}
          >
            {deleting ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
            حذف نهائي
          </button>
        </div>
      </div>
    </div>
  );
}

export default function StorePage() {
  return (
    <RouteGuard>
      <StorePageContent />
    </RouteGuard>
  );
}
