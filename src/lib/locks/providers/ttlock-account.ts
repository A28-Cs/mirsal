// VIORA — TTLock account inspection (admin-only)
//
// Lists every lock registered under the configured TTLock app-user account,
// straight from the Cloud API. This is distinct from `TtlockProvider` (which
// drives a single already-linked lock for guests/ops) — it's an admin
// convenience so the numeric `lockId` needed for `SmartLock.externalId` can
// be looked up from inside VIORA instead of hand-copying it out of the
// TTLock/Sciener app.
//
// Docs: https://euopen.ttlock.com/doc -> "Lock List" (GET /v3/lock/list)

import { TtlockAuth, type TtlockConfig } from './ttlock-auth';

export interface TtlockAccountLock {
  lockId: number;
  lockName: string;
  lockMac: string | null;
  /** Battery percentage 0-100, or null when not reported by the list endpoint. */
  battery: number | null;
  /** Present when TTLock reports a linked gateway for this lock. */
  hasGateway: boolean | null;
}

interface TtlockListResponse {
  errcode?: number;
  errmsg?: string;
  list?: Array<{
    lockId: number;
    lockName?: string;
    lockMac?: string;
    electricQuantity?: number;
    hasGateway?: number; // TTLock returns 0/1
  }>;
  pages?: number;
}

/**
 * Fetch every lock registered under the configured TTLock app-user account.
 * Paginates internally and returns the full list (VIORA portfolios are far
 * below TTLock's page-size ceiling, so a generous single page size covers
 * almost everyone; the loop is only a safety net for larger accounts).
 */
export async function listAccountLocks(cfg: TtlockConfig): Promise<TtlockAccountLock[]> {
  const auth = new TtlockAuth(cfg);
  const token = await auth.getAccessToken();

  const results: TtlockAccountLock[] = [];
  const pageSize = 200;

  // Defensive cap so a misbehaving account/response can't loop forever.
  for (let pageNo = 1; pageNo <= 20; pageNo++) {
    const qs = new URLSearchParams({
      clientId: cfg.clientId,
      accessToken: token,
      pageNo: String(pageNo),
      pageSize: String(pageSize),
      date: String(Date.now()),
    });
    const res = await fetch(`${cfg.apiBase}/v3/lock/list?${qs.toString()}`, { method: 'GET' });
    const json = (await res.json().catch(() => null)) as TtlockListResponse | null;
    if (json == null) {
      throw new Error(`ttlock_bad_response:http_${res.status}`);
    }
    if (json.errcode != null && json.errcode !== 0) {
      throw new Error(`ttlock_listLocks_failed:${json.errcode}:${json.errmsg ?? ''}`);
    }

    const page = json.list ?? [];
    for (const l of page) {
      results.push({
        lockId: l.lockId,
        lockName: l.lockName?.trim() || `قفل #${l.lockId}`,
        lockMac: l.lockMac ?? null,
        battery: typeof l.electricQuantity === 'number' ? l.electricQuantity : null,
        hasGateway: typeof l.hasGateway === 'number' ? l.hasGateway === 1 : null,
      });
    }

    const totalPages = json.pages ?? 1;
    if (pageNo >= totalPages || page.length === 0) break;
  }

  return results;
}
