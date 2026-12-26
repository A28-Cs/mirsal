'use client';

// LockCard — one lock in the Smart Lock Management Dashboard's grid, built
// from the design reference's own card anatomy: a `.surface-card` shell
// (20px radius, hairline translucent border, two-layer soft shadow), the
// lock's identifying number rendered as a `.code-chip` (mono + tabular
// figures) beside a soft-tinted connectivity chip, a muted meta line, and a
// footer whose single gradient primary action is the obvious thing to do.
//
// Answers at a glance, in the reference's own reading order: which lock,
// is it connected, where is it, when did it last do something, what's its
// battery, and what can I do with it right now.

import {
  Wifi,
  WifiOff,
  BatteryFull,
  BatteryLow,
  Clock,
  KeyRound,
  AlertTriangle,
  LockOpen,
  Loader2,
  ChevronLeft,
} from 'lucide-react';
import { DecoratedLock } from '@/lib/locks/derive';
import { providerLabel } from '@/lib/locks/display';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { metaCls } from '../ui/typography';
import { lockButtonSmCls, lockButtonSecondarySmCls, chipCls, chipMicroCls, chipToneCls } from './lock-ui';

export default function LockCard({
  row,
  highlighted,
  unlockBusy,
  onOpen,
  onUnlockRequest,
}: {
  row: DecoratedLock;
  highlighted: boolean;
  unlockBusy: boolean;
  onOpen: () => void;
  onUnlockRequest: () => void;
}) {
  const fmt = useFormat();
  const units = useAppStore((s) => s.units);
  const { lock, property, offline, lowBattery, notLinked, activeCodeCount, lastEventAt } = row;

  const unlockDisabled = offline || notLinked || unlockBusy;
  // `unitCode` falls back to the (Arabic) lock name when the unit is missing.
  // The `.code-chip` slot is mono + dir=ltr — a machine-value treatment — so
  // only take that path for a real unit number; otherwise render the name in
  // the normal face, or it renders reversed and clipped mid-word.
  const unit = units.find((u) => u.id === lock.unitId);
  const code = unit?.unitNumber;

  return (
    <div
      onClick={onOpen}
      className={`surface-card surface-card-hover group flex cursor-pointer flex-col p-5 ${
        highlighted ? 'ring-2 ring-primary/40' : ''
      }`}
    >
      {/* Identity row — the code reads as the lock's "name plate", exactly
          as the reference leads with its own lock number. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2.5">
            {code ? (
              <span className="code-chip text-2xl font-semibold leading-none" dir="ltr">{code}</span>
            ) : (
              <span className="truncate text-lg font-semibold leading-snug">{lock.name}</span>
            )}
            <span className={`${chipCls} shrink-0 ${offline ? chipToneCls.danger : chipToneCls.success}`}>
              {offline ? <WifiOff className="size-3" /> : <Wifi className="size-3" />}
              {offline ? 'غير متصل' : 'متصل'}
            </span>
          </div>
          <p className={`truncate ${metaCls}`}>
            {property ? `${property.nameAr} · ` : ''}{lock.name}
          </p>
        </div>
        <ChevronLeft className="mt-1 size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:-translate-x-0.5" />
      </div>

      {/* Meta line — the reference's `gap-x-4 gap-y-1 text-xs muted` row. */}
      <div className={`mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 ${metaCls}`}>
        <span className={`inline-flex items-center gap-1.5 ${lowBattery ? 'text-warning-foreground' : ''}`}>
          {lowBattery ? <BatteryLow className="size-3.5" /> : <BatteryFull className="size-3.5" />}
          <span className="code-chip" dir="ltr">{fmt.number(lock.battery)}%</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="size-3.5" />
          {lastEventAt ? fmt.relative(lastEventAt) : lock.lastSeenAt ? fmt.relative(lock.lastSeenAt) : '—'}
        </span>
        {activeCodeCount > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <KeyRound className="size-3.5" />
            <span className="code-chip" dir="ltr">{fmt.number(activeCodeCount)}</span> رموز نشطة
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          {providerLabel[lock.provider]}
          {lock.externalId && <span className="code-chip" dir="ltr">{lock.externalId}</span>}
        </span>
      </div>

      {(notLinked || lowBattery || highlighted) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {notLinked && (
            <span className={`${chipMicroCls} ${chipToneCls.warning}`}>
              <AlertTriangle className="size-3" /> بلا معرّف TTLock
            </span>
          )}
          {lowBattery && (
            <span className={`${chipMicroCls} ${chipToneCls.warning}`}>
              <BatteryLow className="size-3" /> بطارية منخفضة
            </span>
          )}
          {highlighted && <span className={`${chipMicroCls} bg-primary/10 text-primary`}>أُضيف الآن</span>}
        </div>
      )}

      {/* Footer — one gradient primary, one neutral secondary. */}
      <div className="mt-5 flex items-center gap-2 border-t border-border/60 pt-4">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!unlockDisabled) onUnlockRequest();
          }}
          disabled={unlockDisabled}
          title={offline ? 'القفل غير متصل' : notLinked ? 'بلا معرّف TTLock' : undefined}
          className={`${lockButtonSmCls} flex-1`}
        >
          {unlockBusy ? <Loader2 className="animate-spin" /> : <LockOpen />}
          فتح عن بُعد
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className={lockButtonSecondarySmCls}
        >
          تفاصيل
        </button>
      </div>
    </div>
  );
}
