// VIORA — Channel connection status (pure, UI-facing).
//
// Derives a single human "connection status" for a channel link from its
// persisted sync/push state, so the UI can render one clear badge instead of
// separately interpreting lastSyncStatus / lastPushStatus. Pure + testable.

import type { ChannelLink } from '@/types';
import { isApiChannel } from '@/types';

export type ChannelConnectionStatus =
  | 'connected' // last sync/push succeeded
  | 'syncing' // a sync/push is in flight (UI-driven, transient)
  | 'error' // last sync/push failed
  | 'disabled' // link exists but is turned off
  | 'not_connected'; // never synced/pushed yet

export interface ChannelStatusMeta {
  status: ChannelConnectionStatus;
  /** Arabic label for the badge. */
  labelAr: string;
  /** Tailwind classes for the badge chip. */
  className: string;
  /** Dot colour class for a leading status dot. */
  dotClassName: string;
}

const META: Record<ChannelConnectionStatus, Omit<ChannelStatusMeta, 'status'>> = {
  connected: {
    labelAr: 'متصل',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    dotClassName: 'bg-emerald-500',
  },
  syncing: {
    labelAr: 'جارٍ المزامنة',
    className: 'bg-amber-50 text-amber-700 border border-amber-200',
    dotClassName: 'bg-amber-500 animate-pulse',
  },
  error: {
    labelAr: 'خطأ',
    className: 'bg-red-50 text-red-700 border border-red-200',
    dotClassName: 'bg-red-500',
  },
  disabled: {
    labelAr: 'معطّل',
    className: 'bg-gray-100 text-gray-500 border border-gray-200',
    dotClassName: 'bg-gray-400',
  },
  not_connected: {
    labelAr: 'غير متصل',
    className: 'bg-slate-50 text-slate-500 border border-slate-200',
    dotClassName: 'bg-slate-300',
  },
};

/**
 * Derive the connection status for a link.
 * @param link      the channel link
 * @param isSyncing true when the UI has a sync/push in flight for this link
 */
export function deriveChannelStatus(
  link: ChannelLink,
  isSyncing = false,
): ChannelConnectionStatus {
  if (isSyncing) return 'syncing';
  if (!link.enabled) return 'disabled';

  // For API channels the outbound push is the primary signal; for iCal-only
  // links the inbound sync is. Consider BOTH so a link is "connected" when
  // either direction has succeeded, and "error" when the relevant one failed.
  const relevant: Array<ChannelLink['lastSyncStatus'] | ChannelLink['lastPushStatus']> =
    isApiChannel(link.platform)
      ? [link.lastPushStatus, link.lastSyncStatus]
      : [link.lastSyncStatus, link.lastPushStatus];

  if (relevant.some((s) => s === 'error')) return 'error';
  if (relevant.some((s) => s === 'success')) return 'connected';
  return 'not_connected';
}

/** Full badge metadata (status + label + classes) for a link. */
export function channelStatusMeta(
  link: ChannelLink,
  isSyncing = false,
): ChannelStatusMeta {
  const status = deriveChannelStatus(link, isSyncing);
  return { status, ...META[status] };
}

/** Metadata lookup by raw status (for legends / filters). */
export function statusMetaFor(status: ChannelConnectionStatus): ChannelStatusMeta {
  return { status, ...META[status] };
}
