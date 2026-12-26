// Shared builder for the searchable UNIT picker used across forms
// (new booking / new task / new maintenance report). Keeps the option label,
// hint, and search keywords consistent everywhere so the type-to-filter UX
// behaves identically on every screen.

import type { Property, Unit } from '@/types';
import type { SearchableOption } from '@/components/ui/SearchableSelect';

/**
 * Turn a list of units into SearchableSelect options.
 *
 * Label:  "<العقار> - وحدة <رقم>"
 * Hint:   optional trailing detail (e.g. price/night) rendered after the label.
 * Keywords: unit number + property name/city so the search box matches any of
 *           them (helpful when the label is long).
 */
export function buildUnitOptions(
  units: Unit[],
  properties: Property[],
  opts: { withPrice?: boolean } = {},
): SearchableOption[] {
  return units.map((unit) => {
    const prop = properties.find((p) => p.id === unit.propertyId);
    const propName = prop?.nameAr ?? '';
    const label = `${propName ? `${propName} - ` : ''}وحدة ${unit.unitNumber}`;
    const hint = opts.withPrice ? `${unit.pricePerNight} ر.س/ليلة` : undefined;
    const keywords = [unit.unitNumber, propName, prop?.city ?? '', prop?.name ?? '']
      .filter(Boolean)
      .join(' ');
    return { value: unit.id, label, hint, keywords };
  });
}
