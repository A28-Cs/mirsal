// VIORA — Automation engine
//
// The single entry point that powers "the system runs itself". When a domain
// event happens (booking checked out, payment paid, ...), a thin call to
// `runAutomation(trigger, booking)` finds every enabled rule for that trigger,
// checks its conditions, runs its actions, and records an AutomationLog row.
//
// Design rules:
//  - NEVER throws into the caller. A failing automation must not break the
//    booking/payment operation that triggered it. Everything is wrapped.
//  - Server-side only (uses Prisma + message/notification providers).
//  - Each run is recorded for audit, success or failure.

import { prisma } from '@/lib/prisma';
import { mapBooking } from '@/lib/data/mappers';
import type { Booking } from '@/types';
import type {
  AutomationAction,
  AutomationActionType,
  AutomationConditions,
  AutomationTrigger,
  AutomationLogActionDetail,
} from '@/types';
import { ACTION_MAP, type ActionContext } from './actions';
import { ensureDefaultRows as ensureWhatsAppDefaultRows } from '@/lib/messages/whatsapp-case-templates';

/** Cast the JSON `actions` column into a typed array, safely. */
function parseActions(raw: unknown): AutomationAction[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a): a is { type: string; params?: unknown } => !!a && typeof a === 'object' && 'type' in a)
    .map((a) => ({
      type: a.type as AutomationActionType,
      params: (a.params && typeof a.params === 'object' ? a.params : {}) as Record<string, unknown>,
    }));
}

function parseConditions(raw: unknown): AutomationConditions {
  if (!raw || typeof raw !== 'object') return {};
  return raw as AutomationConditions;
}

/** Does the booking satisfy the rule's optional conditions? */
function conditionsMatch(cond: AutomationConditions, booking: Booking): boolean {
  if (cond.source && cond.source !== booking.source) return false;
  if (cond.propertyId && cond.propertyId !== booking.propertyId) return false;
  return true;
}

export interface RunOptions {
  /** If set, only run this single rule (used by "اختبار" / manual run). */
  ruleId?: string;
}

/**
 * Run all enabled rules for a trigger against a booking. Returns the number of
 * rules that fired. Safe: swallows and logs all errors.
 */
export async function runAutomation(
  trigger: AutomationTrigger,
  booking: Booking,
  opts: RunOptions = {},
): Promise<number> {
  try {
    // The built-in "واتساب — تأكيد الحجز" / "واتساب — تعديل تواريخ الحجز"
    // cases ship `defaultEnabled: true` in code, but that's only ever
    // materialised into a real AutomationRule row when an admin opens
    // Settings → WhatsApp templates. Ensure it here too so the very first
    // occurrence of either trigger — regardless of whether anyone has
    // visited that settings page — already finds the row.
    if (trigger === 'booking_created' || trigger === 'booking_dates_changed') {
      await ensureWhatsAppDefaultRows().catch((e) =>
        console.error('[automation] ensureWhatsAppDefaultRows failed:', e),
      );
    }

    const rules = await prisma.automationRule.findMany({
      where: {
        trigger,
        enabled: true,
        ...(opts.ruleId ? { id: opts.ruleId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    if (rules.length === 0) return 0;

    // Cache unit + property names once for nicer messages.
    const [unit, property] = await Promise.all([
      prisma.unit.findUnique({ where: { id: booking.unitId }, select: { unitNumber: true } }).catch(() => null),
      prisma.property
        .findUnique({
          where: { id: booking.propertyId },
          // companyId rides along to scope any notification an action creates
          // to this booking's tenant (see the create_notification action).
          select: { nameAr: true, companyId: true },
        })
        .catch(() => null),
    ]);

    let fired = 0;
    for (const rule of rules) {
      const conditions = parseConditions(rule.conditions);
      if (!conditionsMatch(conditions, booking)) continue;

      const actions = parseActions(rule.actions);
      const detail: AutomationLogActionDetail[] = [];

      for (const action of actions) {
        const def = ACTION_MAP[action.type];
        if (!def) {
          detail.push({ type: action.type, ok: false, detail: 'إجراء غير معروف' });
          continue;
        }
        const ctx: ActionContext = {
          booking,
          unitNumber: unit?.unitNumber,
          propertyName: property?.nameAr,
          companyId: property?.companyId ?? null,
          params: action.params ?? {},
        };
        const res = await def.execute(ctx);
        detail.push({ type: action.type, ok: res.ok, detail: res.detail });
      }

      const success = detail.every((d) => d.ok);
      const summary =
        detail.length === 0
          ? 'لا توجد إجراءات'
          : detail.map((d) => d.detail).join(' • ');

      await prisma.automationLog
        .create({
          data: {
            ruleId: rule.id,
            ruleName: rule.name,
            trigger,
            success,
            summary,
            bookingId: booking.id,
            detail: detail as unknown as object,
          },
        })
        .catch((e) => console.error('[automation] log write failed:', e));

      fired++;
    }
    return fired;
  } catch (err) {
    console.error('[automation] engine error:', err instanceof Error ? err.message : err);
    return 0;
  }
}

/**
 * Convenience: fetch a booking by id and run a trigger. Used by API routes that
 * only have the booking id at hand. Safe / non-throwing.
 */
export async function runAutomationForBookingId(
  trigger: AutomationTrigger,
  bookingId: string,
): Promise<number> {
  try {
    const row = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!row) return 0;
    return runAutomation(trigger, mapBooking(row));
  } catch (err) {
    console.error('[automation] runForBookingId error:', err);
    return 0;
  }
}

/** Map a booking status change to its trigger (or null if none). */
export function statusChangeTrigger(
  from: string | undefined,
  to: string | undefined,
): AutomationTrigger | null {
  if (!to || from === to) return null;
  switch (to) {
    case 'checked_in':
      return 'booking_checked_in';
    case 'checked_out':
      return 'booking_checked_out';
    case 'cancelled':
      return 'booking_cancelled';
    default:
      return null;
  }
}
