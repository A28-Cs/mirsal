'use client';

import { useEffect } from 'react';

// Persistent anonymous visitor token (localStorage — survives across visits,
// so the same browser is one visitor forever) + a per-tab-session flag
// (sessionStorage) so navigating between marketing pages fires ONE ping per
// session, not one per page.
const VISITOR_KEY = 'viora-visitor-id';
const SESSION_KEY = 'viora-visit-pinged';

function visitorId(): string | null {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `v_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    // Storage blocked (private mode / hardened browser) — skip rather than
    // count the same browser as a new visitor on every page.
    return null;
  }
}

/**
 * Invisible beacon mounted in MarketingShell: registers this browser as a
 * visitor of the public site (POST /api/site-visits) once per tab session.
 * The admin dashboard's «زوار الموقع» KPI is counted from these pings.
 */
export default function SiteVisitTracker() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SESSION_KEY)) return;
    } catch {
      return;
    }
    const id = visitorId();
    if (!id) return;
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      return;
    }
    void fetch('/api/site-visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: id }),
      keepalive: true,
    }).catch(() => {
      // A failed ping must never disturb the marketing page.
    });
  }, []);

  return null;
}
