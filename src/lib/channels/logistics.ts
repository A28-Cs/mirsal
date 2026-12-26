// VIORA — Post-cancellation logistics (operations trigger).
//
// When a channel booking is cancelled, freeing the calendar is only half the
// job. Operations still need the unit turned around: the previous guest may
// have already occupied it, so the safe default is to route the unit to a
// "Needs Cleaning" state and dispatch a cleaning task for the crew — exactly
// as we do on a normal check-out (see automation/cleaning.ts), but triggered
// by the cancellation instead of a check-out.
//
// This module is deliberately small, side-effect-focused and NEVER throws for
// expected conditions, so the cancellation engine can call it inside (or right
// after) its transaction without risking the core calendar release.
//
// Two effects, both idempotent:
//   1. Unit status  -> 'cleaning'  ("Needs Cleaning") — but only when the unit
//      is not already mid-stay for a DIFFERENT active booking (we never steal a
//      unit that is legitimately occupied/reserved by someone else).
//   2. A 'cleaning' Task for the crew, tied to the cancelled booking, photo-
//      gated (before/after) like every other cleaning task. Skipped if one
//      already exists for the booking.

import type { Prisma, PrismaClient } from '@prisma/client';

/** A Prisma client OR an interactive-transaction client — both work here. */
type Db = PrismaClient | Prisma.TransactionClient;

export interface CancellationLogisticsInput {
  bookingId: string;
  unitId: string;
  propertyId: string;
  guestName: string;
  /** YYYY-MM-DD, for the task description. */
  checkOut: string;
  /** Who to stamp as creator; falls back to 'system'. */
  createdBy?: string | null;
  reason: string;
}

export interface CancellationLogisticsResult {
  /** Whether the unit status was moved to 'cleaning'. */
  unitFlaggedForCleaning: boolean;
  /** Created cleaning task id, when a new one was dispatched. */
  cleaningTaskId?: string;
  /** True when a cleaning task already existed (idempotent no-op). */
  cleaningTaskExisted: boolean;
}

/** Standard description stamped on a cancellation-triggered cleaning task. */
export function cancellationCleaningDescription(input: {
  guestName: string;
  reason: string;
}): string {
  return (
    `تنظيف بعد إلغاء حجز الضيف «${input.guestName}» (السبب: ${input.reason}). ` +
    `يجب رفع صورة «قبل» عند الوصول وصورة «بعد» عند الانتهاء — ` +
    `لا يمكن إغلاق المهمة قبل رفع الصورتين.`
  );
}

/**
 * Run the post-cancellation logistics for a single booking.
 *
 * Pass the engine's transaction client (`tx`) so the unit flag + task creation
 * commit atomically with the booking cancellation. Safe to call with the base
 * `prisma` client too. Never throws for expected conditions.
 */
export async function runCancellationLogistics(
  db: Db,
  input: CancellationLogisticsInput,
): Promise<CancellationLogisticsResult> {
  const result: CancellationLogisticsResult = {
    unitFlaggedForCleaning: false,
    cleaningTaskExisted: false,
  };

  // ---- 1) Flag the unit "Needs Cleaning" (guarded) ----------------------
  // Only move to 'cleaning' when the unit isn't actively serving another
  // stay. If some OTHER active (non-cancelled) booking currently blocks the
  // unit, leave its status alone — that booking still owns the calendar.
  const now = new Date();
  const otherActive = await db.booking.count({
    where: {
      unitId: input.unitId,
      id: { not: input.bookingId },
      status: { in: ['confirmed', 'checked_in'] },
      checkIn: { lte: now },
      checkOut: { gt: now },
    },
  });

  if (otherActive === 0) {
    await db.unit
      .update({ where: { id: input.unitId }, data: { status: 'cleaning' } })
      .then(() => {
        result.unitFlaggedForCleaning = true;
      })
      .catch(() => undefined);
  }

  // ---- 2) Dispatch a cleaning task (idempotent) -------------------------
  const existing = await db.task
    .findFirst({
      where: { bookingId: input.bookingId, type: 'cleaning' },
      select: { id: true },
    })
    .catch(() => null);

  if (existing) {
    result.cleaningTaskExisted = true;
    return result;
  }

  const property = await db.property
    .findUnique({ where: { id: input.propertyId }, select: { companyId: true } })
    .catch(() => null);

  // TaskAudit.actorId is a hard foreign key to users.id. This used to stamp the
  // literal string 'system', which matches no user, so EVERY cancellation-
  // triggered task creation violated the constraint and was swallowed by the
  // catch below: the unit was flagged "Needs Cleaning" but no crew was ever
  // dispatched, silently. Resolve a real user, and if there isn't one, create
  // the task WITHOUT an audit row — losing the audit line is survivable, losing
  // the cleaning task is not.
  const actor = input.createdBy
    ? await db.user
        .findUnique({
          where: { id: input.createdBy },
          select: { id: true, name: true, role: true },
        })
        .catch(() => null)
    : null;

  const auditLog = actor
    ? {
        create: [
          {
            action: 'created' as const,
            toStatus: 'new' as const,
            actorId: actor.id,
            actorName: `${actor.name} — عبر محرك الإلغاء`,
            actorRole: actor.role,
            note: `إنشاء تلقائي عند إلغاء الحجز — يتطلب صورتي «قبل» و«بعد». السبب: ${input.reason}.`,
          },
        ],
      }
    : undefined;

  const task = await db.task
    .create({
      data: {
        type: 'cleaning',
        unitId: input.unitId,
        propertyId: input.propertyId,
        bookingId: input.bookingId,
        status: 'new',
        priority: 'high',
        title: 'تنظيف بعد إلغاء الحجز',
        description: cancellationCleaningDescription({
          guestName: input.guestName,
          reason: input.reason,
        }),
        companyId: property?.companyId ?? null,
        scheduledDate: new Date(input.checkOut),
        // Plain required String with no FK (unlike TaskAudit.actorId), so the
        // 'system' sentinel is safe here.
        createdBy: actor?.id ?? input.createdBy ?? 'system',
        ...(auditLog ? { auditLog } : {}),
      },
      select: { id: true },
    })
    .catch((err: unknown) => {
      // Never break the calendar release — but never fail silently either.
      console.error(
        `[CANCELLATION] cleaning task NOT created for booking=${input.bookingId} ` +
          `unit=${input.unitId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    });

  if (task) result.cleaningTaskId = task.id;
  return result;
}
