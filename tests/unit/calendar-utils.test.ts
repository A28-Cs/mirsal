import { describe, it, expect } from 'vitest';
import {
  dayMs, msToStr, startOfWeek, weekDays, monthGrid, shiftAnchor, viewTitle, DAY_MS,
} from '@/lib/calendar-utils';

describe('calendar-utils', () => {
  it('dayMs / msToStr round-trip', () => {
    expect(msToStr(dayMs('2026-07-15'))).toBe('2026-07-15');
  });

  it('startOfWeek anchors to Sunday', () => {
    // 2026-07-15 is a Wednesday -> week starts Sunday 2026-07-12.
    expect(msToStr(startOfWeek(dayMs('2026-07-15')))).toBe('2026-07-12');
  });

  it('weekDays returns 7 consecutive days Sun→Sat', () => {
    const days = weekDays(dayMs('2026-07-15'));
    expect(days).toHaveLength(7);
    expect(msToStr(days[0])).toBe('2026-07-12');
    expect(msToStr(days[6])).toBe('2026-07-18');
    expect(days[1] - days[0]).toBe(DAY_MS);
  });

  it('monthGrid pads to whole weeks and contains every day', () => {
    const cells = monthGrid(2026, 6); // July 2026 (month index 6)
    expect(cells.length % 7).toBe(0);
    const realDays = cells.filter((c): c is number => c !== null);
    expect(realDays).toHaveLength(31);
    expect(msToStr(realDays[0])).toBe('2026-07-01');
    expect(msToStr(realDays[30])).toBe('2026-07-31');
  });

  it('shiftAnchor moves by view unit', () => {
    const base = dayMs('2026-07-15');
    expect(msToStr(shiftAnchor(base, 'day', 1))).toBe('2026-07-16');
    expect(msToStr(shiftAnchor(base, 'week', -1))).toBe('2026-07-08');
    expect(msToStr(shiftAnchor(base, 'month', 1))).toBe('2026-08-01');
  });

  it('viewTitle formats each mode', () => {
    const base = dayMs('2026-07-15');
    expect(viewTitle(base, 'month')).toContain('يوليو');
    // Day numbers render with Eastern Arabic-Indic digits by design — see
    // numberingSystemFor() in src/lib/time/datetime.ts, which explicitly maps
    // the 'ar' language to numberingSystem 'arab'. '15' -> '١٥'.
    expect(viewTitle(base, 'day')).toContain('١٥');
    expect(viewTitle(base, 'week')).toContain('—');
  });
});
