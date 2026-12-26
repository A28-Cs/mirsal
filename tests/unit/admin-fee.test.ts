// VIORA — administrative fee engine (المصاريف الإدارية).
//
// Locks the rounding rule, the exempt-types list, the on_top/deducted split,
// the corrective-entry fee mirror, and the DB rate-resolution precedence
// (company override > app_settings > DEFAULT_ADMIN_FEE_RATE).

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock the Prisma client BEFORE importing the modules under test — mirrors
// tests/unit/app-settings.test.ts's in-memory backing for `appSetting`, plus
// an in-memory `company` table for the per-tenant rate override.
// ---------------------------------------------------------------------------
const settingsStore = new Map<string, string>();
const companyStore = new Map<string, { adminFeeRate: number | null }>();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    appSetting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
        const v = settingsStore.get(where.key);
        return v === undefined ? null : { key: where.key, value: v };
      }),
      upsert: vi.fn(async ({ where, create, update }: {
        where: { key: string };
        create: { value: string };
        update: { value: string };
      }) => {
        settingsStore.set(where.key, update?.value ?? create?.value);
        return { key: where.key, value: settingsStore.get(where.key) };
      }),
    },
    company: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = companyStore.get(where.id);
        return row ? { adminFeeRate: row.adminFeeRate } : null;
      }),
    },
  },
}));

import * as settings from '@/lib/settings/app-settings';
import {
  DEFAULT_ADMIN_FEE_RATE,
  computeAdminFee,
  normalizeFeeRate,
  applyAdminFee,
  feeModeFor,
  invertDirection,
  isFeeExempt,
  mirrorAdminFee,
  resolveAdminFeeRate,
  setAdminFeeRate,
} from '@/lib/finance/admin-fee';

beforeEach(() => {
  settingsStore.clear();
  companyStore.clear();
  settings.__resetSettingsCache();
});

describe('computeAdminFee — whole-SAR, half-up rounding', () => {
  it('rounds 1.5 up to 2 (half-up, not banker\'s rounding)', () => {
    expect(computeAdminFee(50, 3)).toBe(2);
  });

  it('rounds 493.8 up to 494', () => {
    expect(computeAdminFee(12345, 4)).toBe(494);
  });

  it('rounds 493.48 down to 493', () => {
    expect(computeAdminFee(12337, 4)).toBe(493);
  });

  it('is zero for a zero base', () => {
    expect(computeAdminFee(0, 4)).toBe(0);
  });

  it('computes on the MAGNITUDE — a negative base still yields a positive fee', () => {
    expect(computeAdminFee(-10000, 4)).toBe(400);
  });
});

describe('normalizeFeeRate — rate clamp', () => {
  it('clamps above 100 down to 100', () => {
    expect(computeAdminFee(1000, 150)).toBe(1000);
  });

  it('clamps a negative rate to 0', () => {
    expect(computeAdminFee(1000, -5)).toBe(0);
  });

  it('falls back to the default for non-finite input', () => {
    expect(normalizeFeeRate(NaN)).toBe(DEFAULT_ADMIN_FEE_RATE);
    expect(normalizeFeeRate(undefined)).toBe(DEFAULT_ADMIN_FEE_RATE);
    expect(normalizeFeeRate(null)).toBe(DEFAULT_ADMIN_FEE_RATE);
  });
});

describe('feeModeFor / invertDirection', () => {
  it('inbound -> on_top, outbound -> deducted', () => {
    expect(feeModeFor('inbound')).toBe('on_top');
    expect(feeModeFor('outbound')).toBe('deducted');
  });

  it('flips inbound<->outbound', () => {
    expect(invertDirection('inbound')).toBe('outbound');
    expect(invertDirection('outbound')).toBe('inbound');
  });
});

describe('isFeeExempt', () => {
  it('exempts commission, transfer, and corrective_entry', () => {
    expect(isFeeExempt('commission')).toBe(true);
    expect(isFeeExempt('transfer')).toBe(true);
    expect(isFeeExempt('corrective_entry')).toBe(true);
  });

  it('does not exempt revenue, expense, adjustment, or settlement', () => {
    expect(isFeeExempt('revenue')).toBe(false);
    expect(isFeeExempt('expense')).toBe(false);
    expect(isFeeExempt('adjustment')).toBe(false);
    expect(isFeeExempt('settlement')).toBe(false);
  });
});

describe('applyAdminFee', () => {
  it('on_top: the payer owes base + fee; the party is unaffected', () => {
    const applied = applyAdminFee({ base: 10000, rate: 4, type: 'revenue', direction: 'inbound' });
    expect(applied.fee).toBe(400);
    expect(applied.mode).toBe('on_top');
    expect(applied.payerTotal).toBe(10400);
    expect(applied.netToParty).toBe(10000);
  });

  it('deducted: the party nets base - fee; the payer total is unaffected', () => {
    const applied = applyAdminFee({ base: 10000, rate: 4, type: 'settlement', direction: 'outbound' });
    expect(applied.fee).toBe(400);
    expect(applied.mode).toBe('deducted');
    expect(applied.netToParty).toBe(9600);
    expect(applied.payerTotal).toBe(10000);
  });

  it('a modeOverride wins over the direction-derived mode', () => {
    const applied = applyAdminFee({
      base: 10000, rate: 4, type: 'revenue', direction: 'inbound', modeOverride: 'deducted',
    });
    expect(applied.mode).toBe('deducted');
    expect(applied.netToParty).toBe(9600);
  });

  it('exempt types always return a zeroed, unattributed result', () => {
    for (const type of ['commission', 'transfer', 'corrective_entry'] as const) {
      const applied = applyAdminFee({ base: 10000, rate: 4, type, direction: 'outbound' });
      expect(applied.fee).toBe(0);
      expect(applied.rate).toBeNull();
      expect(applied.mode).toBeNull();
    }
  });
});

describe('mirrorAdminFee — corrective entries', () => {
  it('a full reversal mirrors exactly -originalFee', () => {
    expect(mirrorAdminFee({ amount: 10000, adminFee: 400 }, -10000)).toBe(-400);
  });

  it('a partial correction pro-rates the fee', () => {
    // 2,500 of a 10,000 original (fee 400) -> 25% -> -100.
    expect(mirrorAdminFee({ amount: 10000, adminFee: 400 }, 2500)).toBe(-100);
  });

  it('never pro-rates past the original fee magnitude', () => {
    // A correction larger than the original amount still caps at -originalFee.
    expect(mirrorAdminFee({ amount: 10000, adminFee: 400 }, -50000)).toBe(-400);
  });

  it('returns 0 when the original had no amount to pro-rate against', () => {
    expect(mirrorAdminFee({ amount: 0, adminFee: 0 }, -500)).toBe(0);
  });

  it('returns 0 when the original carried no fee', () => {
    expect(mirrorAdminFee({ amount: 10000, adminFee: 0 }, -10000)).toBe(0);
  });
});

describe('resolveAdminFeeRate — precedence: company > app_settings > default', () => {
  it('falls back to the hard-coded default when nothing is set', async () => {
    expect(await resolveAdminFeeRate(null)).toBe(DEFAULT_ADMIN_FEE_RATE);
  });

  it('an app_settings override wins over the default', async () => {
    await setAdminFeeRate(6, 'tester');
    expect(await resolveAdminFeeRate(null)).toBe(6);
  });

  it('a company override wins over the app_settings override', async () => {
    await setAdminFeeRate(6, 'tester');
    companyStore.set('co1', { adminFeeRate: 2.5 });
    expect(await resolveAdminFeeRate('co1')).toBe(2.5);
    // A different / unknown company still falls through to the platform rate.
    expect(await resolveAdminFeeRate('co-unknown')).toBe(6);
  });
});
