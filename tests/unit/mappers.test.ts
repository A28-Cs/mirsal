import { describe, it, expect } from 'vitest';
import {
  mapSmartLock,
  mapTask,
  mapAccessCode,
  mapTransaction,
  mapTransfer,
  iso,
  dateStr,
} from '@/lib/data/mappers';

// The mappers are pure field transforms. We feed them plain objects shaped like
// the Prisma rows (cast to `any`) and assert the domain output — no DB needed.

describe('date helpers', () => {
  it('dateStr yields YYYY-MM-DD', () => {
    expect(dateStr(new Date('2026-07-11T12:34:56.000Z'))).toBe('2026-07-11');
  });
  it('iso yields a full ISO string', () => {
    expect(iso(new Date('2026-07-11T12:34:56.000Z'))).toBe('2026-07-11T12:34:56.000Z');
  });
});

describe('mapSmartLock (Phase 2c)', () => {
  const base = {
    id: 'lock1',
    name: 'الباب الرئيسي',
    provider: 'ttlock',
    externalId: '998877',
    status: 'online',
    battery: 90,
    lastSeenAt: new Date('2026-07-11T10:00:00.000Z'),
    unitId: 'unit1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  it('maps all core fields including the TTLock externalId', () => {
    const out = mapSmartLock(base as any);
    expect(out.id).toBe('lock1');
    expect(out.provider).toBe('ttlock');
    expect(out.externalId).toBe('998877');
    expect(out.unitId).toBe('unit1');
    expect(out.battery).toBe(90);
    expect(out.lastSeenAt).toBe('2026-07-11T10:00:00.000Z');
    expect(out.accessCodes).toBeUndefined();
  });

  it('coerces a null externalId to undefined', () => {
    const out = mapSmartLock({ ...base, externalId: null } as any);
    expect(out.externalId).toBeUndefined();
  });

  it('maps nested access codes when included', () => {
    const out = mapSmartLock({
      ...base,
      accessCodes: [{
        id: 'c1', code: '1234', label: 'ضيف', type: 'guest', status: 'active',
        validFrom: new Date(0), validTo: new Date(1000), lockId: 'lock1', createdAt: new Date(0),
      }],
    } as any);
    expect(out.accessCodes).toHaveLength(1);
    expect(out.accessCodes![0].code).toBe('1234');
  });
});

describe('mapTask (Phase 1g — relatedTaskId link)', () => {
  const base = {
    id: 't1', type: 'maintenance', unitId: 'u1', propertyId: 'p1',
    status: 'open', priority: 'high', title: 'تسريب',
    checklist: [], photoReport: [], photoBefore: [], photoAfter: [], spareParts: [],
    scheduledDate: new Date('2026-07-12T00:00:00.000Z'),
    createdAt: new Date('2026-07-11T00:00:00.000Z'), createdBy: 'admin',
  };

  it('exposes relatedTaskId when the maintenance report was born from a task', () => {
    const out = mapTask({ ...base, relatedTaskId: 'task-99' } as any);
    expect(out.relatedTaskId).toBe('task-99');
  });

  it('relatedTaskId is undefined when null', () => {
    const out = mapTask({ ...base, relatedTaskId: null } as any);
    expect(out.relatedTaskId).toBeUndefined();
  });
});

describe('mapAccessCode', () => {
  it('maps validity window + externalCodeId', () => {
    const out = mapAccessCode({
      id: 'c1', code: '4321', label: 'نظافة', type: 'cleaning', status: 'active',
      validFrom: new Date('2026-07-11T00:00:00.000Z'), validTo: new Date('2026-07-12T00:00:00.000Z'),
      lockId: 'lock1', externalCodeId: '321:99', createdAt: new Date(0),
    } as any);
    expect(out.code).toBe('4321');
    expect(out.externalCodeId).toBe('321:99');
    expect(out.validTo).toBe('2026-07-12T00:00:00.000Z');
  });
});

describe('mapTransaction (admin fee + two-party fields)', () => {
  const base = {
    id: 'tx1', type: 'revenue', amount: 1000, description: 'd', category: 'c',
    date: new Date('2026-08-01T00:00:00.000Z'), createdAt: new Date('2026-08-01T00:00:00.000Z'),
    notes: null, companyId: null, ownerId: 'own1', propertyId: 'p1', unitId: null, bookingId: null,
    reversesId: null,
    adminFee: 0, adminFeeRate: null, adminFeeMode: null,
    counterpartyType: null, counterpartyId: null, counterpartyName: null, direction: null,
  };

  it('a legacy row (no admin-fee/party columns populated) defaults adminFee to 0 and the rest to undefined', () => {
    const out = mapTransaction(base as any);
    expect(out.adminFee).toBe(0);
    expect(out.adminFeeRate).toBeUndefined();
    expect(out.adminFeeMode).toBeUndefined();
    expect(out.counterpartyType).toBeUndefined();
    expect(out.counterpartyId).toBeUndefined();
    expect(out.counterpartyName).toBeUndefined();
    expect(out.direction).toBeUndefined();
  });

  it('passes through populated admin-fee and two-party fields', () => {
    const out = mapTransaction({
      ...base,
      adminFee: 400, adminFeeRate: 4, adminFeeMode: 'on_top',
      counterpartyType: 'owner', counterpartyId: 'own1', counterpartyName: 'مالك',
      direction: 'inbound',
    } as any);
    expect(out.adminFee).toBe(400);
    expect(out.adminFeeRate).toBe(4);
    expect(out.adminFeeMode).toBe('on_top');
    expect(out.counterpartyType).toBe('owner');
    expect(out.counterpartyName).toBe('مالك');
    expect(out.direction).toBe('inbound');
  });
});

describe('mapTransfer (admin fee)', () => {
  const base = {
    id: 'tr1', type: 'owner_settlement', status: 'completed', amount: 9600, currency: 'SAR',
    fromAccount: 'operating', toAccount: 'owner:own1', ownerId: 'own1', companyId: null,
    reference: null, description: 'd', notes: null, ledgerTxIds: ['tx1'], createdBy: null,
    createdAt: new Date('2026-08-01T00:00:00.000Z'), updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    executedAt: new Date('2026-08-01T00:00:00.000Z'),
    grossAmount: null, adminFee: 0,
  };

  it('a legacy row defaults adminFee to 0 and grossAmount to undefined', () => {
    const out = mapTransfer(base as any);
    expect(out.adminFee).toBe(0);
    expect(out.grossAmount).toBeUndefined();
  });

  it('passes through the gross/fee split for a fee-bearing settlement', () => {
    const out = mapTransfer({ ...base, grossAmount: 10000, adminFee: 400 } as any);
    expect(out.grossAmount).toBe(10000);
    expect(out.adminFee).toBe(400);
    expect(out.amount).toBe(9600); // the NET actually wired
  });
});
