'use client';

// VIORA — the «طلب المزامنة» control on a property card.
//
// One button whose label IS the state of the request, so the operator never has
// to go looking for what happened to it:
//
//   no request        «طلب المزامنة»       → opens the request popup
//   pending/executing «قيد المراجعة»        → disabled, says whose court it's in
//   link ready        «افتح رابط الربط»     → the OAuth half they have to do
//   connected         «مزامنة نشطة»         → plus the connected platforms
//   rejected/failed   «أعد الطلب»           → with the stated reason
//
// This replaced a toggle on the booking card that wrote to client-only state
// and persisted nothing — it looked like a sync switch and was not one.

import { useState } from 'react';
import { Link2, ExternalLink, CheckCircle2, Clock, RotateCcw } from 'lucide-react';
import { requestStatusMeta } from './request-status';
import { platformBrand } from './platform-brand';
import ChannelSyncRequestModal from './ChannelSyncRequestModal';
import type { ChannelConnectionRequest } from '@/types';

export default function PropertySyncAction({
  property,
  request,
  connected,
  onCreated,
}: {
  property: { id: string; name: string; unitCount?: number };
  /** The request this card should reflect (see useChannelRequests.byProperty). */
  request?: ChannelConnectionRequest;
  /** Platforms already live for this property — shown as brand chips. */
  connected: ChannelConnectionRequest[];
  onCreated: (request: ChannelConnectionRequest) => void;
}) {
  const [open, setOpen] = useState(false);

  const meta = request ? requestStatusMeta(request.status) : null;
  const status = request?.status;

  function renderButton() {
    if (status === 'link_sent' && request?.authUrl) {
      return (
        <a
          href={request.authUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title={meta?.hintAr}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-[#C49A6C] px-3 py-2 text-sm font-medium text-[#8a6a42] transition-colors hover:bg-[#C49A6C]/10"
        >
          <ExternalLink size={15} />
          افتح رابط الربط
        </a>
      );
    }

    if (status && meta?.open) {
      return (
        <span
          title={`${request?.channelTitle} — ${meta.hintAr}`}
          className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium ${meta.className}`}
        >
          <Clock size={15} />
          {meta.labelAr}
        </span>
      );
    }

    const retry = status === 'rejected' || status === 'failed';
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={retry ? request?.adminNote || request?.error || undefined : undefined}
        className="flex items-center justify-center gap-1.5 rounded-xl border border-[#C49A6C] px-3 py-2 text-sm font-medium text-[#8a6a42] transition-colors hover:bg-[#C49A6C]/10"
      >
        {retry ? <RotateCcw size={15} /> : <Link2 size={15} />}
        {retry ? 'أعد الطلب' : 'طلب المزامنة'}
      </button>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-1.5" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-1.5">
          {status === 'connected' ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(true);
              }}
              title="اربط منصة أخرى بهذا العقار"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#F0EBE3] px-3 py-2 text-sm font-medium text-[#6E6E6E] transition-colors hover:bg-[#FAF7F2]"
            >
              <Link2 size={15} />
              منصة أخرى
            </button>
          ) : (
            renderButton()
          )}

          {connected.length > 0 && (
            <div className="flex items-center gap-1">
              <CheckCircle2 size={13} className="shrink-0 text-success" />
              {connected.map((r) => {
                const brand = platformBrand(r.channelCode, r.channelTitle);
                return (
                  <span
                    key={r.id}
                    title="مزامنة نشطة مع هذه المنصة"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
                    style={{ backgroundColor: brand.color }}
                  >
                    {brand.initial}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {(status === 'rejected' || status === 'failed') && (request?.adminNote || request?.error) && (
          <p className="text-xs leading-relaxed text-destructive">
            {request.adminNote || request.error}
          </p>
        )}
      </div>

      {open && (
        <ChannelSyncRequestModal
          property={property}
          onClose={() => setOpen(false)}
          onCreated={onCreated}
        />
      )}
    </>
  );
}
