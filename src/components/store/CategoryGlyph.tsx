'use client';

// CategoryGlyph — renders the icon for a product category (product card
// media placeholder, product form preview). A switch over statically
// imported icons rather than "look up a component reference into a variable
// then render that variable" (the old `categoryIcon()` helper): the latter
// trips `react-hooks/static-components` (ESLint reads the dynamically
// selected reference as "a new component created during render"), while a
// switch that returns one of several *directly referenced* icon elements is
// the rule's own recommended shape. Same category → icon mapping as before,
// unchanged.

import type { LucideProps } from 'lucide-react';
import { Gift, SprayCan, BedDouble, UtensilsCrossed, Wrench, Package } from 'lucide-react';
import type { ProductCategory } from '@/lib/store-products';

export default function CategoryGlyph({ category, ...props }: { category: string } & LucideProps) {
  switch (category as ProductCategory) {
    case 'amenities':
      return <Gift {...props} />;
    case 'cleaning':
      return <SprayCan {...props} />;
    case 'linen':
      return <BedDouble {...props} />;
    case 'kitchen':
      return <UtensilsCrossed {...props} />;
    case 'maintenance':
      return <Wrench {...props} />;
    default:
      return <Package {...props} />;
  }
}
