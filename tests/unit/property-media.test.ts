import { describe, it, expect } from 'vitest';
import { mapProperty, mapPropertyDocument } from '@/lib/data/mappers';

// ---------------------------------------------------------------------------
// Property Management enhancement — image gallery + property-scoped documents.
// These cover (1) the pure mappers for the new fields/model, and (2) the
// tenant-isolation decision that both property-document API routes apply.
// ---------------------------------------------------------------------------

describe('mapProperty images', () => {
  const base = {
    id: 'p1',
    name: 'VIORA Residences',
    nameAr: 'فيورا ريزيدنس',
    address: 'حي الملقا',
    city: 'الرياض',
    type: 'apartment',
    ownerId: 'u7',
    operatorId: 'u2',
    companyId: 'c1',
    totalUnits: 8,
    images: ['https://cdn/a.jpg', 'https://cdn/b.jpg'],
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
  };

  it('passes the image gallery through', () => {
    const out = mapProperty(base as any);
    expect(out.images).toEqual(['https://cdn/a.jpg', 'https://cdn/b.jpg']);
  });

  it('defaults a null/undefined gallery to an empty array', () => {
    expect(mapProperty({ ...base, images: null } as any).images).toEqual([]);
    expect(mapProperty({ ...base, images: undefined } as any).images).toEqual([]);
  });
});

describe('mapPropertyDocument', () => {
  const base = {
    id: 'pdoc1',
    title: 'صك ملكية العقار',
    notes: 'موثّق',
    category: 'deed',
    fileData: 'data:application/pdf;base64,AAAA',
    fileName: 'deed.pdf',
    fileSize: 197,
    fileType: 'application/pdf',
    propertyId: 'p1',
    companyId: 'c1',
    uploadedBy: 'u2',
    uploaderName: 'مشغّل',
    createdAt: new Date('2026-07-15T10:00:00.000Z'),
    updatedAt: new Date('2026-07-15T10:00:00.000Z'),
  };

  it('maps every field and keeps property linkage', () => {
    const out = mapPropertyDocument(base as any);
    expect(out.id).toBe('pdoc1');
    expect(out.propertyId).toBe('p1');
    expect(out.companyId).toBe('c1');
    expect(out.category).toBe('deed');
    expect(out.fileType).toBe('application/pdf');
    expect(out.createdAt).toBe('2026-07-15T10:00:00.000Z');
  });

  it('coerces nullable fields to undefined and falls back category to other', () => {
    const out = mapPropertyDocument({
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

// The tenant-isolation rule shared by GET/POST/DELETE on property documents,
// mirrored here as a pure function so the decision matrix is locked down.
type Scope = {
  isAdmin: boolean;
  isExecutor: boolean;
  companyId: string | null;
};
function canAccessPropertyDoc(
  scope: Scope | null,
  propertyCompanyId: string | null,
): 'ok' | 'unauthorized' | 'forbidden' {
  if (!scope) return 'unauthorized';
  if (scope.isAdmin) return 'ok';
  if (scope.isExecutor) return 'forbidden';
  if (!scope.companyId || propertyCompanyId !== scope.companyId) return 'forbidden';
  return 'ok';
}

describe('property document tenant isolation', () => {
  it('rejects an unauthenticated request', () => {
    expect(canAccessPropertyDoc(null, 'c1')).toBe('unauthorized');
  });

  it('lets an admin access any property', () => {
    const admin: Scope = { isAdmin: true, isExecutor: false, companyId: null };
    expect(canAccessPropertyDoc(admin, 'c1')).toBe('ok');
    expect(canAccessPropertyDoc(admin, null)).toBe('ok');
  });

  it('blocks executors (cleaning/maintenance crews) from the cabinet', () => {
    const exec: Scope = { isAdmin: false, isExecutor: true, companyId: 'c1' };
    expect(canAccessPropertyDoc(exec, 'c1')).toBe('forbidden');
  });

  it('lets a company user access only their own company property', () => {
    const c1: Scope = { isAdmin: false, isExecutor: false, companyId: 'c1' };
    expect(canAccessPropertyDoc(c1, 'c1')).toBe('ok');
    expect(canAccessPropertyDoc(c1, 'c2')).toBe('forbidden');
    expect(canAccessPropertyDoc(c1, null)).toBe('forbidden');
  });

  it('blocks a company user with no company id', () => {
    const noco: Scope = { isAdmin: false, isExecutor: false, companyId: null };
    expect(canAccessPropertyDoc(noco, 'c1')).toBe('forbidden');
  });
});
