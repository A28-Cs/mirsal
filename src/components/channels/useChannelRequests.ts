'use client';

// VIORA — the operating company's channel connection requests, loaded once per
// page and indexed by property.
//
// Fetched at the page level rather than per card on purpose: a portfolio page
// renders many properties, and one request per card would be N round-trips for
// data the server can return in one list.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ChannelConnectionRequest } from '@/types';
import { LIVE_REQUEST_STATUSES } from './request-status';

export function useChannelRequests(enabled = true) {
  const [requests, setRequests] = useState<ChannelConnectionRequest[]>([]);
  const [loading, setLoading] = useState(enabled);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await fetch('/api/channel-manager/channex/connection-requests', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = await res.json();
      if (json?.ok) setRequests(json.data as ChannelConnectionRequest[]);
    } catch {
      // A failed load leaves the cards showing «طلب المزامنة»; submitting then
      // 409s with a readable message rather than silently duplicating.
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    // Deferred: `refresh` flips `loading` synchronously, and a setState in an
    // effect body cascades an extra render before the first paint.
    queueMicrotask(() => {
      void refresh();
    });
  }, [refresh]);

  /** Merge one request into local state without a full refetch. */
  const upsert = useCallback((request: ChannelConnectionRequest) => {
    setRequests((prev) => {
      const index = prev.findIndex((r) => r.id === request.id);
      if (index === -1) return [request, ...prev];
      const next = [...prev];
      next[index] = request;
      return next;
    });
  }, []);

  /**
   * The request each property's card should reflect: the newest one still
   * holding the slot, or — when there is none — the newest terminal one, so the
   * card can offer «أعد الطلب» with the rejection reason instead of pretending
   * nothing ever happened.
   */
  const byProperty = useMemo(() => {
    const map = new Map<string, ChannelConnectionRequest>();
    const live = new Set<string>(LIVE_REQUEST_STATUSES);
    // `requests` arrives newest-first from the API.
    for (const request of requests) {
      const current = map.get(request.propertyId);
      if (!current) {
        map.set(request.propertyId, request);
        continue;
      }
      if (!live.has(current.status) && live.has(request.status)) {
        map.set(request.propertyId, request);
      }
    }
    return map;
  }, [requests]);

  /** Every request for one property, newest first (the card's platform list). */
  const allByProperty = useMemo(() => {
    const map = new Map<string, ChannelConnectionRequest[]>();
    for (const request of requests) {
      const list = map.get(request.propertyId) ?? [];
      list.push(request);
      map.set(request.propertyId, list);
    }
    return map;
  }, [requests]);

  return { requests, byProperty, allByProperty, loading, refresh, upsert };
}
