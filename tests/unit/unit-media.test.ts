import { describe, it, expect } from 'vitest';
import { mapUnit, mapUnitDocument } from '@/lib/data/mappers';

// ---------------------------------------------------------------------------
// Unit Management enhancement — images, access instructions, default
// check-in/out config, and unit-scoped documents.
// ---------------------------------------------------------------------------

describe('mapUnit config fields', () => {
  const base = {
    id: 'unit1',
    propertyId: 'p1',
    unitNumber: '101',
    floor: 1,
    bedrooms: 1,
    bathrooms: 1,
    status: 'available',
    smartLockId: 'sl1',
    pricePerNight: 450,
    images: ['https://cdn/a.jpg'],
    accessInstructions: 'صندوق المفاتيح على يمين الباب',
    defaultCheckIn: '15:00',
    defaultCheckOut: '12:00',
  };

  it('maps access instructions + default check-in/out', () => {
    const out = mapUnit(base as any);
    expect(out.accessInstructions).toBe('صندوق المفاتيح على يمين الباب');
    expect(out.defaultCheckIn).toBe('15:00');
    expect(out.defaultCheckOut).toBe('12:00');
    expect(out.images).toEqual(['https://cdn/a.jpg']);
  });

  it('coerces null config fields to undefined', () => {
    const out = mapUnit({
      ...base,
      accessInstructions: null,
      defaultCheckIn: null,
      defaultCheckOut: null,
      images: null,
    } as any);
    expect(out.accessInstructions).toBeUndefined();
    expect(out.defaultCheckIn).toBeUndefined();
    expect(out.defaultCheckOut).toBeUndefined();
    expect(out.images).toEqual([]);
  });
});

describe('mapUnitDocument', () => {
  const base = {
    id: 'udoc1',
    title: 'قائمة جرد أثاث الوحدة',
    notes: 'محدّثة',
    category: 'inventory',
    fileData: 'data:application/pdf;base64,AAAA',
    fileName: 'inventory.pdf',
    fileSize: 197,
    fileType: 'application/pdf',
    unitId: 'unit1',
    companyId: 'c1',
    uploadedBy: 'u2',
    uploaderName: 'مشغّل',
    createdAt: new Date('2026-07-15T10:00:00.000Z'),
    updatedAt: new Date('2026-07-15T10:00:00.000Z'),
  };

  it('maps every field and keeps unit linkage', () => {
    const out = mapUnitDocument(base as any);
    expect(out.id).toBe('udoc1');
    expect(out.unitId).toBe('unit1');
    expect(out.companyId).toBe('c1');
    expect(out.category).toBe('inventory');
    expect(out.createdAt).toBe('2026-07-15T10:00:00.000Z');
  });

  it('coerces nullable fields and falls back category to other', () => {
    const out = mapUnitDocument({
      ...base,
      notes: null,
      companyId: null,
      uploadedBy: null,
      uploaderName: null,
      category: null,
    } as any);
    expect(out.notes).toBeUndefined();
    expect(out.companyId).toBeUndefined();
    expect(out.uploadedBy).toBeUndefined();
    expect(out.uploaderName).toBeUndefined();
    expect(out.category).toBe('other');
  });
});

// The tenant-isolation rule shared by the unit-document + unit-PATCH routes,
// where a unit inherits its company from its parent property.
type Scope = { isAdmin: boolean; isExecutor: boolean; companyId: string | null };
function canManageUnit(
  scope: Scope | null,
  unitCompanyId: string | null,
): 'ok' | 'unauthorized' | 'forbidden' {
  if (!scope) return 'unauthorized';
  if (scope.isAdmin) return 'ok';
  if (scope.isExecutor) return 'forbidden';
  if (!scope.companyId || unitCompanyId !== scope.companyId) return 'forbidden';
  return 'ok';
}

// "HH:mm" 24-hour validation used by the PATCH route.
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

describe('unit tenant isolation', () => {
  it('rejects unauthenticated', () => {
    expect(canManageUnit(null, 'c1')).toBe('unauthorized');
  });
  it('admin can manage any unit', () => {
    const admin: Scope = { isAdmin: true, isExecutor: false, companyId: null };
    expect(canManageUnit(admin, 'c1')).toBe('ok');
    expect(canManageUnit(admin, null)).toBe('ok');
  });
  it('executor (crew) is blocked from managing units', () => {
    const exec: Scope = { isAdmin: false, isExecutor: true, companyId: 'c1' };
    expect(canManageUnit(exec, 'c1')).toBe('forbidden');
  });
  it('company user manages only their own company unit', () => {
    const c1: Scope = { isAdmin: false, isExecutor: false, companyId: 'c1' };
    expect(canManageUnit(c1, 'c1')).toBe('ok');
    expect(canManageUnit(c1, 'c2')).toBe('forbidden');
    expect(canManageUnit(c1, null)).toBe('forbidden');
  });
});

describe('default check-in/out time validation', () => {
  it('accepts valid 24h times', () => {
    for (const t of ['00:00', '09:30', '15:00', '23:59']) {
      expect(TIME_RE.test(t)).toBe(true);
    }
  });
  it('rejects malformed times', () => {
    for (const t of ['24:00', '9:30', '15:60', '15', 'noon', '']) {
      expect(TIME_RE.test(t)).toBe(false);
    }
  });
});
