// VIORA — unit tests for the recurring-task expansion engine + category resolver.
//
// Pure logic only (no DB / network). Day math is UTC to match the calendar.

import { describe, it, expect } from 'vitest';
import {
  DAY_MS,
  dayMsOf,
  msToDateStr,
  isRecurring,
  occurrencesInRange,
  expandTaskOccurrences,
  recurrenceLabelAr,
} from '@/lib/tasks/recurrence';
import { resolveTaskCategory, taskTypeCalendarConfig } from '@/lib/config';
import type { Task, TaskCategory } from '@/types';

// Minimal Task factory — only the fields the engine reads matter.
function task(partial: Partial<Task>): Task {
  return {
    id: partial.id ?? 't1',
    type: partial.type ?? 'cleaning',
    unitId: partial.unitId ?? 'u1',
    status: partial.status ?? 'new',
    priority: partial.priority ?? 'medium',
    title: partial.title ?? 'مهمة',
    scheduledDate: partial.scheduledDate ?? '2026-01-10',
    createdBy: partial.createdBy ?? 'admin',
    createdAt: partial.createdAt ?? '2026-01-01T00:00:00.000Z',
    ...partial,
  } as Task;
}

describe('date helpers', () => {
  it('round-trips a YYYY-MM-DD through ms', () => {
    const ms = dayMsOf('2026-03-15');
    expect(msToDateStr(ms)).toBe('2026-03-15');
  });

  it('dayMsOf strips any time component', () => {
    expect(dayMsOf('2026-03-15T13:45:00.000Z')).toBe(Date.UTC(2026, 2, 15));
  });
});

describe('isRecurring', () => {
  it('false when no recurrence or frequency none', () => {
    expect(isRecurring({ recurrence: undefined })).toBe(false);
    expect(isRecurring({ recurrence: { frequency: 'none' } })).toBe(false);
  });
  it('true for daily/weekly/monthly', () => {
    expect(isRecurring({ recurrence: { frequency: 'daily' } })).toBe(true);
    expect(isRecurring({ recurrence: { frequency: 'weekly' } })).toBe(true);
    expect(isRecurring({ recurrence: { frequency: 'monthly' } })).toBe(true);
  });
});

describe('occurrencesInRange — non-recurring', () => {
  it('yields the single scheduledDate when in window', () => {
    const from = dayMsOf('2026-01-01');
    const to = dayMsOf('2026-01-31');
    expect(occurrencesInRange(task({ scheduledDate: '2026-01-10' }), from, to)).toEqual(['2026-01-10']);
  });
  it('yields nothing when the scheduledDate is outside the window', () => {
    const from = dayMsOf('2026-02-01');
    const to = dayMsOf('2026-02-28');
    expect(occurrencesInRange(task({ scheduledDate: '2026-01-10' }), from, to)).toEqual([]);
  });
});

describe('occurrencesInRange — daily', () => {
  it('emits every day in the window respecting interval', () => {
    const from = dayMsOf('2026-01-10');
    const to = dayMsOf('2026-01-16');
    const t = task({ scheduledDate: '2026-01-10', recurrence: { frequency: 'daily', interval: 2 } });
    expect(occurrencesInRange(t, from, to)).toEqual(['2026-01-10', '2026-01-12', '2026-01-14', '2026-01-16']);
  });
  it('stops at recurrence.until (inclusive)', () => {
    const from = dayMsOf('2026-01-10');
    const to = dayMsOf('2026-01-31');
    const t = task({ scheduledDate: '2026-01-10', recurrence: { frequency: 'daily', until: '2026-01-12' } });
    expect(occurrencesInRange(t, from, to)).toEqual(['2026-01-10', '2026-01-11', '2026-01-12']);
  });
});

describe('occurrencesInRange — weekly', () => {
  it('steps by 7 days', () => {
    const from = dayMsOf('2026-01-01');
    const to = dayMsOf('2026-01-31');
    const t = task({ scheduledDate: '2026-01-05', recurrence: { frequency: 'weekly' } });
    expect(occurrencesInRange(t, from, to)).toEqual(['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26']);
  });
});

describe('occurrencesInRange — monthly', () => {
  it('advances by month, clamping to the last valid day', () => {
    const from = dayMsOf('2026-01-01');
    const to = dayMsOf('2026-04-30');
    const t = task({ scheduledDate: '2026-01-31', recurrence: { frequency: 'monthly' } });
    // Jan-31 -> Feb-28 (2026 not a leap year) -> Mar-31 -> Apr-30
    expect(occurrencesInRange(t, from, to)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
});

describe('expandTaskOccurrences', () => {
  it('flags recurring instances that are not the original scheduledDate', () => {
    const from = dayMsOf('2026-01-10');
    const to = dayMsOf('2026-01-12');
    const t = task({ id: 'x', scheduledDate: '2026-01-10', recurrence: { frequency: 'daily' } });
    const occ = expandTaskOccurrences([t], from, to);
    expect(occ.map((o) => o.occurrenceDate)).toEqual(['2026-01-10', '2026-01-11', '2026-01-12']);
    expect(occ.map((o) => o.isRecurringInstance)).toEqual([false, true, true]);
  });
  it('windows a non-recurring task correctly', () => {
    const t = task({ scheduledDate: '2026-01-10' });
    expect(expandTaskOccurrences([t], dayMsOf('2026-01-11'), dayMsOf('2026-01-20'))).toEqual([]);
  });
});

describe('recurrenceLabelAr', () => {
  it('returns null for none/undefined', () => {
    expect(recurrenceLabelAr(undefined)).toBeNull();
    expect(recurrenceLabelAr({ frequency: 'none' })).toBeNull();
  });
  it('returns the singular Arabic label', () => {
    expect(recurrenceLabelAr({ frequency: 'daily' })).toBe('يومياً');
    expect(recurrenceLabelAr({ frequency: 'weekly' })).toBe('أسبوعياً');
    expect(recurrenceLabelAr({ frequency: 'monthly' })).toBe('شهرياً');
  });
  it('returns the interval form when interval > 1', () => {
    expect(recurrenceLabelAr({ frequency: 'weekly', interval: 2 })).toBe('كل 2 أسابيع');
  });
});

describe('resolveTaskCategory', () => {
  it('resolves the three built-ins from taskTypeCalendarConfig', () => {
    for (const key of Object.keys(taskTypeCalendarConfig)) {
      expect(resolveTaskCategory(key, [])).toBe(taskTypeCalendarConfig[key as keyof typeof taskTypeCalendarConfig]);
    }
  });
  it('resolves a custom category by key with its chosen color', () => {
    const custom: TaskCategory = { id: 'c1', key: 'security', labelAr: 'فحص أمني', color: 'blue', createdAt: '2026-01-01T00:00:00.000Z' };
    const style = resolveTaskCategory('security', [custom]);
    expect(style.labelAr).toBe('فحص أمني');
    expect(style.dot).toContain('blue');
  });
  it('degrades gracefully for an unknown key (deleted custom category)', () => {
    const style = resolveTaskCategory('ghost', []);
    expect(style.labelAr).toBe('ghost');
    expect(style.dot).toContain('slate');
  });
});

describe('DAY_MS constant', () => {
  it('is 24h in ms', () => {
    expect(DAY_MS).toBe(24 * 60 * 60 * 1000);
  });
});
