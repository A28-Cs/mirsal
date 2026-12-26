'use client';

// LockSummaryCards — 6 compact, clickable KPI cards: total / connected /
// offline / active codes / low battery / needs attention. Click a card to
// narrow the grid to that condition, click the active card again to clear.
//
// Styled in the design reference's vocabulary: `.surface-card` shells, the
// value set as a `.code-chip` (mono + tabular figures, so the six numbers
// line up as a row of readable gauges rather than drifting with Cairo's
// proportional digits), and a soft-tinted icon puck whose tone carries the
// card's meaning — success for healthy states, warning for "needs a look",
// destructive for offline. Counts come from rows already narrowed by search
// + property (see lib/locks/derive.ts), so the numbers always match the grid
// below independently of the status filter a card itself drives.

import { Lock, Wifi, WifiOff, KeyRound, BatteryLow, AlertTriangle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { LockKpiKey } from '@/lib/locks/derive';
import { useFormat } from '@/lib/time/useFormat';
import { metricLabelCls } from '../ui/typography';
import { chipToneCls, LockChipTone } from './lock-ui';

/** `tone` is the puck's resting color; `alertTone` (when set) takes over
 *  once the count is non-zero — an offline card is neutral at 0 and reads
 *  as a problem the moment it isn't. */
const CARDS: { key: LockKpiKey; icon: LucideIcon; label: string; tone: LockChipTone; alertTone?: LockChipTone }[] = [
  { key: 'total', icon: Lock, label: 'إجمالي الأقفال', tone: 'neutral' },
  { key: 'online', icon: Wifi, label: 'متصلة', tone: 'success' },
  { key: 'offline', icon: WifiOff, label: 'غير متصلة', tone: 'neutral', alertTone: 'danger' },
  { key: 'activeCodes', icon: KeyRound, label: 'رموز نشطة', tone: 'success' },
  { key: 'lowBattery', icon: BatteryLow, label: 'بطارية منخفضة', tone: 'neutral', alertTone: 'warning' },
  { key: 'attention', icon: AlertTriangle, label: 'تحتاج انتباه', tone: 'neutral', alertTone: 'warning' },
];

export default function LockSummaryCards({
  counts,
  active,
  onSelect,
}: {
  counts: Record<LockKpiKey, number>;
  active: LockKpiKey | null;
  onSelect: (key: LockKpiKey | null) => void;
}) {
  const fmt = useFormat();

  return (
    // Six-across only from `xl`. At `lg` (1024px) six columns leave ~70px per
    // label — enough to wrap "إجمالي الأقفال" and "بطارية منخفضة" onto two
    // lines, which reads as unpolished on a common laptop width. Two rows of
    // three is the better trade below that.
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {CARDS.map(({ key, icon: Icon, label, tone, alertTone }) => {
        const isActive = active === key;
        const value = counts[key];
        const effectiveTone = alertTone && value > 0 ? alertTone : tone;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelect(isActive ? null : key)}
            aria-pressed={isActive}
            className={`surface-card surface-card-hover p-4 text-start ${isActive ? 'ring-2 ring-primary/40' : ''}`}
          >
            {/* Value and icon share the top row — both are narrow and fixed
                in size — so the label below owns the card's FULL width.
                Labels here run up to "بطارية منخفضة"/"إجمالي الأقفال"; pairing
                one against the icon on a single row left ~77px for ~89px of
                text and clipped them mid-word at the 6-column breakpoint. */}
            <div className="flex items-start justify-between gap-2">
              <p className="code-chip text-2xl font-semibold leading-none" dir="ltr">{fmt.number(value)}</p>
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${chipToneCls[effectiveTone]}`}>
                <Icon className="size-3.5" />
              </span>
            </div>
            <p className={`mt-2.5 ${metricLabelCls}`}>{label}</p>
          </button>
        );
      })}
    </div>
  );
}
