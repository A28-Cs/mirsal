import { describe, it, expect } from 'vitest';
import { isVisibleToOperator } from '@/app/api/users/route';

const OPERATOR_ID = 'op1';

describe('isVisibleToOperator', () => {
  it('always shows the operator their own row', () => {
    expect(
      isVisibleToOperator(
        { id: OPERATOR_ID, role: 'operator', companyId: 'c1' },
        { scopeUserId: OPERATOR_ID, partnerOwnerIds: new Set(), engagedOnly: false, engagedCompanyIds: new Set() },
      ),
    ).toBe(true);
    expect(
      isVisibleToOperator(
        { id: OPERATOR_ID, role: 'operator', companyId: 'c1' },
        { scopeUserId: OPERATOR_ID, partnerOwnerIds: new Set(), engagedOnly: true, engagedCompanyIds: new Set() },
      ),
    ).toBe(true);
  });

  it('never shows an admin or an operator of ANOTHER company, regardless of scope', () => {
    for (const engagedOnly of [false, true]) {
      expect(
        isVisibleToOperator(
          { id: 'admin1', role: 'admin', companyId: null },
          { scopeUserId: OPERATOR_ID, scopeCompanyId: 'c1', partnerOwnerIds: new Set(), engagedOnly, engagedCompanyIds: new Set() },
        ),
      ).toBe(false);
      expect(
        isVisibleToOperator(
          { id: 'op2', role: 'operator', companyId: 'c2' },
          { scopeUserId: OPERATOR_ID, scopeCompanyId: 'c1', partnerOwnerIds: new Set(), engagedOnly, engagedCompanyIds: new Set() },
        ),
      ).toBe(false);
      // No resolvable own company -> no fellow-staff match is possible either.
      expect(
        isVisibleToOperator(
          { id: 'op2', role: 'operator', companyId: 'c2' },
          { scopeUserId: OPERATOR_ID, partnerOwnerIds: new Set(), engagedOnly, engagedCompanyIds: new Set() },
        ),
      ).toBe(false);
    }
  });

  it('staff accounts (role operator) of the operator OWN company are always visible', () => {
    for (const engagedOnly of [false, true]) {
      expect(
        isVisibleToOperator(
          { id: 'staff1', role: 'operator', companyId: 'c1' },
          { scopeUserId: OPERATOR_ID, scopeCompanyId: 'c1', partnerOwnerIds: new Set(), engagedOnly, engagedCompanyIds: new Set() },
        ),
      ).toBe(true);
    }
  });

  it('owners are scoped by partnerOwnerIds regardless of scope', () => {
    for (const engagedOnly of [false, true]) {
      expect(
        isVisibleToOperator(
          { id: 'owner1', role: 'owner', companyId: null },
          { scopeUserId: OPERATOR_ID, partnerOwnerIds: new Set(['owner1']), engagedOnly, engagedCompanyIds: new Set() },
        ),
      ).toBe(true);
      expect(
        isVisibleToOperator(
          { id: 'owner2', role: 'owner', companyId: null },
          { scopeUserId: OPERATOR_ID, partnerOwnerIds: new Set(['owner1']), engagedOnly, engagedCompanyIds: new Set() },
        ),
      ).toBe(false);
    }
  });

  it('cleaning/maintenance staff: platform-wide by default, engaged-company-only under scope=engaged', () => {
    const worker = { id: 'w1', role: 'cleaning_worker' as const, companyId: 'exec-co' };

    // Default: visible regardless of any task history.
    expect(
      isVisibleToOperator(worker, {
        scopeUserId: OPERATOR_ID,
        partnerOwnerIds: new Set(),
        engagedOnly: false,
        engagedCompanyIds: new Set(),
      }),
    ).toBe(true);

    // scope=engaged, no task ever routed to their company: hidden.
    expect(
      isVisibleToOperator(worker, {
        scopeUserId: OPERATOR_ID,
        partnerOwnerIds: new Set(),
        engagedOnly: true,
        engagedCompanyIds: new Set(),
      }),
    ).toBe(false);

    // scope=engaged, a task WAS routed to their company: visible.
    expect(
      isVisibleToOperator(worker, {
        scopeUserId: OPERATOR_ID,
        partnerOwnerIds: new Set(),
        engagedOnly: true,
        engagedCompanyIds: new Set(['exec-co']),
      }),
    ).toBe(true);
  });

  it('cleaning/maintenance staff hired directly under the operator\'s own company are always visible, even with zero task history', () => {
    const ownTeamMember = { id: 'w3', role: 'cleaning_supervisor' as const, companyId: 'c1' };
    expect(
      isVisibleToOperator(ownTeamMember, {
        scopeUserId: OPERATOR_ID,
        scopeCompanyId: 'c1',
        partnerOwnerIds: new Set(),
        engagedOnly: true,
        engagedCompanyIds: new Set(), // no task ever assigned to them
      }),
    ).toBe(true);

    // A DIFFERENT (external) company's staff still needs real engagement.
    const externalCompanyStaff = { id: 'w4', role: 'cleaning_supervisor' as const, companyId: 'exec-co' };
    expect(
      isVisibleToOperator(externalCompanyStaff, {
        scopeUserId: OPERATOR_ID,
        scopeCompanyId: 'c1',
        partnerOwnerIds: new Set(),
        engagedOnly: true,
        engagedCompanyIds: new Set(),
      }),
    ).toBe(false);
  });

  it('a company-less cleaning/maintenance row is never "engaged" (defensive: should not normally occur)', () => {
    const orphan = { id: 'w2', role: 'maintenance_worker' as const, companyId: null };
    expect(
      isVisibleToOperator(orphan, {
        scopeUserId: OPERATOR_ID,
        partnerOwnerIds: new Set(),
        engagedOnly: true,
        engagedCompanyIds: new Set(['exec-co']),
      }),
    ).toBe(false);
  });
});
