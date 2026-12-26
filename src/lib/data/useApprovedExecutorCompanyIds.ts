'use client';

// VIORA — approved-executor-company-ids client hook
//
// Feeds the task-creation/assignment pickers (AddTaskModal, AddMaintenanceModal,
// AssignTaskModal) the operator's own set of APPROVED CompanyPartnership
// executor companies, per type — see CompanyPartnership in the schema and
// GET /api/company-partnerships/approved-executor-ids.
//
// Scoped to the OPERATOR role only: that route's permission entry restricts
// GET to `operator` (admin bypasses the gate entirely server-side, and a
// supervisor never needs their own company's list here — see the gate in
// POST /api/tasks, which always resolves the check against the PROPERTY's
// operating company, not the caller's own companyId). Fetching for any other
// role would just 403 against the proxy for no benefit, so this hook no-ops
// for them and the picker/gate below stays exactly as it was pre-feature —
// server-side validation (POST/PATCH /api/tasks) remains the real backstop
// for any path this client-side convenience doesn't cover.

import { useEffect, useState } from 'react';
import { useAppStore } from '@/store';
import { api } from '@/lib/data/client';

/**
 * `null` per type = the gate does not apply to this caller (not an operator —
 * skip filtering entirely, preserving pre-feature behaviour). A `string[]`
 * (possibly empty) = the caller IS an operator and this is their actual
 * approved-partner list for that type — an empty array means "fully
 * blocked", not "no restriction".
 */
export type ApprovedByType = Record<'cleaning' | 'maintenance', string[] | null>;

const NOT_APPLICABLE: ApprovedByType = { cleaning: null, maintenance: null };

export function useApprovedExecutorCompanyIds(): ApprovedByType {
  const currentUser = useAppStore((s) => s.currentUser);
  const isOperator = currentUser?.role === 'operator';
  // Only ever written to from inside the effect's async fetch below (after
  // an await) — never synchronously in the effect body, so a role switch
  // mid-session (not the mounted-modal steady state, but e.g. impersonation)
  // is handled by the `fetched` derivation below, not by resetting this.
  const [fetched, setFetched] = useState<{ forRole: boolean; cleaning: string[]; maintenance: string[] } | null>(null);

  useEffect(() => {
    if (!isOperator) return;
    let cancelled = false;
    (async () => {
      try {
        const [cleaning, maintenance] = await Promise.all([
          api.getApprovedExecutorCompanyIds('cleaning'),
          api.getApprovedExecutorCompanyIds('maintenance'),
        ]);
        if (!cancelled) setFetched({ forRole: isOperator, cleaning, maintenance });
      } catch (e) {
        console.error('approved executor ids load failed', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOperator]);

  // Derived during render, not synced via a second effect+setState: a
  // non-operator (or a fetch that hasn't resolved yet, or one that resolved
  // for a since-changed role) sees NOT_APPLICABLE; only a fresh operator
  // fetch is surfaced.
  if (!isOperator || !fetched || fetched.forRole !== isOperator) return NOT_APPLICABLE;
  return { cleaning: fetched.cleaning, maintenance: fetched.maintenance };
}
