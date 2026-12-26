// VIORA Store — the operations supply catalog («المتجر»).
//
// The catalog is real data from `/api/products` (Prisma `Product` model) and
// is ADMIN-MANAGED (2026-08-24: the supplier role was removed platform-wide —
// only an admin may add/edit/delete a listing). Operators and cleaning crews
// browse, add to cart, and submit a Store order request — see CartBar and
// OrdersPanel for the checkout flow (no payment; an admin confirms/rejects/
// fulfills, see api-permissions 'orders').
//
// This module only holds the category taxonomy, which must match the mobile
// app's `_categories` in store_screen.dart and the seeded rows.
//
// The 5 categories below are VIORA's own concept for a short-term-rental
// operations supply store — richer and more on-brand than a generic
// smart-locks/perfumes/furniture placeholder set, so this is the taxonomy
// both platforms and the database converge on.

export type ProductCategory = 'amenities' | 'cleaning' | 'linen' | 'kitchen' | 'maintenance';

export const PRODUCT_CATEGORIES: { id: ProductCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'amenities', label: 'مستلزمات الضيافة' },
  { id: 'cleaning', label: 'مواد التنظيف' },
  { id: 'linen', label: 'مفروشات' },
  { id: 'kitchen', label: 'المطبخ' },
  { id: 'maintenance', label: 'الصيانة' },
];
