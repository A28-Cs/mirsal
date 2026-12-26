import { describe, it, expect } from 'vitest';
import { buildUnitOptions } from '@/lib/unit-options';
import type { Property, Unit } from '@/types';

// Minimal fixtures — only the fields buildUnitOptions reads.
function unit(over: Partial<Unit> = {}): Unit {
  return {
    id: 'u1',
    propertyId: 'p1',
    unitNumber: '101',
    floor: 1,
    bedrooms: 2,
    bathrooms: 1,
    status: 'available',
    pricePerNight: 300,
    images: [],
    ...over,
  } as Unit;
}

function property(over: Partial<Property> = {}): Property {
  return {
    id: 'p1',
    name: 'Palm Tower',
    nameAr: 'برج النخيل',
    address: 'x',
    city: 'الرياض',
    type: 'apartment',
    ownerId: 'o1',
    operatorId: 'op1',
    totalUnits: 10,
    createdAt: '2026-01-01',
    ...over,
  } as Property;
}

describe('buildUnitOptions (Phase 1b/1d — searchable unit picker)', () => {
  it('produces one option per unit with value = unit id', () => {
    const opts = buildUnitOptions([unit({ id: 'a' }), unit({ id: 'b', unitNumber: '102' })], [property()]);
    expect(opts).toHaveLength(2);
    expect(opts.map((o) => o.value)).toEqual(['a', 'b']);
  });

  it('labels include Arabic property name + unit number', () => {
    const opts = buildUnitOptions([unit({ unitNumber: '505' })], [property({ nameAr: 'برج النخيل' })]);
    expect(opts[0].label).toBe('برج النخيل - وحدة 505');
  });

  it('falls back to just the unit label when property is missing', () => {
    const opts = buildUnitOptions([unit({ propertyId: 'ghost' })], [property({ id: 'p1' })]);
    expect(opts[0].label).toBe('وحدة 101');
  });

  it('includes price hint only when withPrice is set', () => {
    const withPrice = buildUnitOptions([unit({ pricePerNight: 450 })], [property()], { withPrice: true });
    expect(withPrice[0].hint).toBe('450 ر.س/ليلة');
    const without = buildUnitOptions([unit()], [property()]);
    expect(without[0].hint).toBeUndefined();
  });

  it('builds search keywords from unit number, names and city', () => {
    const opts = buildUnitOptions(
      [unit({ unitNumber: '777' })],
      [property({ nameAr: 'برج النخيل', name: 'Palm', city: 'جدة' })],
    );
    expect(opts[0].keywords).toContain('777');
    expect(opts[0].keywords).toContain('برج النخيل');
    expect(opts[0].keywords).toContain('جدة');
    expect(opts[0].keywords).toContain('Palm');
  });

  it('handles an empty unit list', () => {
    expect(buildUnitOptions([], [property()])).toEqual([]);
  });
});
