import { describe, it, expect } from 'vitest';
import { rolesForCompanyType } from '@/app/api/companies/[id]/staff/route';

describe('rolesForCompanyType', () => {
  it('cleaning companies only staff cleaning roles', () => {
    expect(rolesForCompanyType('cleaning')).toEqual([
      'cleaning_supervisor',
      'cleaning_worker',
    ]);
  });

  it('maintenance companies only staff maintenance roles', () => {
    expect(rolesForCompanyType('maintenance')).toEqual([
      'maintenance_supervisor',
      'maintenance_worker',
    ]);
  });

  it('operator companies staff the full operational roster — but never owners', () => {
    const roles = rolesForCompanyType('operator');
    expect(roles).toContain('operator');
    expect(roles).toContain('cleaning_worker');
    expect(roles).toContain('maintenance_worker');
    // 2026-08-24: the supplier role was removed platform-wide — pin the
    // roster's exact size so a future addition is deliberate, not silent.
    expect(roles).toHaveLength(5);
    // never offers admin
    expect(roles).not.toContain('admin');
    // 2026-08-20: owner creation is operator-exclusive and goes through
    // POST /api/users (managedByCompanyId) — the admin staff tab must not
    // be a second door that creates link-less owners.
    expect(roles).not.toContain('owner');
  });
});
