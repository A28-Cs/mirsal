'use client';

// ChannelMixCard — bookings by source as ranked horizontal bars (answers
// "where do our bookings come from, and how concentrated are we?"). A bar
// list beats a pie here: channels are compared against each other, and
// five-plus slices in a pie are unreadable. Share and gross value ride along
// so the count isn't the only story.

import { Share2 } from 'lucide-react';
import type { BookingSource } from '@/types';
import { useFormat } from '@/lib/time/useFormat';
import type { ChannelSlice } from '@/lib/reports/analytics';
import ReportSection, { SectionEmpty } from './ReportSection';
import { CHART } from './report-ui';

export const SOURCE_LABEL: Record<BookingSource, string> = {
  airbnb: 'Airbnb',
  booking_com: 'Booking.com',
  agoda: 'Agoda',
  expedia: 'Expedia',
  almatar: 'المطار',
  almosafer: 'المسافر',
  vrbo: 'Vrbo',
  other: 'قناة أخرى',
  manual: 'مباشر',
};

export default function ChannelMixCard({ channels }: { channels: ChannelSlice[] }) {
  const fmt = useFormat();
  const max = Math.max(1, ...channels.map((c) => c.count));

  return (
    <ReportSection icon={Share2} title="الحجوزات حسب القناة" description="توزيع الحجوزات على مصادرها خلال الفترة" className="min-h-[340px]">
      {channels.length === 0 ? (
        <SectionEmpty icon={Share2} text="لا توجد حجوزات في هذه الفترة" />
      ) : (
        <ul className="space-y-3.5">
          {channels.map((c, i) => (
            <li key={c.source}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="text-xs font-semibold tabular-nums text-muted-foreground">{fmt.number(i + 1)}</span>
                  <span className="truncate font-medium text-foreground">{SOURCE_LABEL[c.source] ?? c.source}</span>
                </span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <span className="text-xs text-muted-foreground">{fmt.money(Math.round(c.amount))}</span>
                  <span className="font-semibold tabular-nums text-foreground">{fmt.number(c.count)}</span>
                  <span className="w-11 text-end text-xs font-semibold tabular-nums text-primary">
                    {fmt.number(c.share, { maximumFractionDigits: 0 })}%
                  </span>
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${(c.count / max) * 100}%`, background: i === 0 ? CHART.gold : 'color-mix(in oklab, var(--primary) 55%, var(--muted))' }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </ReportSection>
  );
}
