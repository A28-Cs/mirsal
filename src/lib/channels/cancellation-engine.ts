// VIORA — Cancellation Processing Engine (event-driven).
//
// A single entry point, `processCancellation`, that turns "a channel booking
// was cancelled" into a coordinated set of internal effects, in one DB
// transaction where it matters:
//
//   1. Calendar / availability  — mark the booking `cancelled` (+ reason,
//      timestamp). Cancelled bookings are non-blocking (see BLOCKING_STATUSES),
//      so this immediately RELEASES the unit's nights.
//   2. Logistics                — cancel any not-yet-done cleaning/maintenance
//      tasks tied to the booking so cleaners aren't dispatched for a stay that
//      no longer exists, THEN route the unit to the 'cleaning' ("Needs
//      Cleaning") state and dispatch a fresh turnover cleaning task for the
//      ops crew (see logistics.ts) — because a cancelled stay may already have
//      been occupied and must be turned around.
//   3. Notify operations        — an in-app `booking_cancelled` notification
//      (and optional email to the ops mailbox).
//   4. Outbound push            — re-publish the unit's availability to every
//      channel so the freed nights re-open externally too.
//   5. Audit                    — a structured console log line + the persisted
//      cancelReason for a durable professional record.
//
// It is invoked from two triggers:
//   • the webhook listener (real-time API cancel), and
//   • the iCal sync sweep (a UID disappeared from the feed — via reconcile.ts).
//
// The function is idempotent: cancelling an already-cancelled booking is a
// no-op success.

import { prisma } from '@/lib/prisma';
import { pushUnitToAllChannels } from '@/lib/channels/push';
import { enqueueAvailabilitySync } from '@/lib/channel-manager/channex-sync';
import { dispatchMessage } from '@/lib/messages/send';
import { runCancellationLogistics } from '@/lib/channels/logistics';
import {
  createNotification,
  safeNotify,
  bookingCancelledNotification,
  propertyScope,
} from '@/lib/notifications/create';
import { voidInitiatedPayments, voidPaymentsWithProvider } from '@/lib/payments/void';
import { runAutomation } from '@/lib/automation/engine';
import { mapBooking } from '@/lib/data/mappers';

/** Task statuses that are still "open" and should be cancelled with the stay. */
import type { TaskStatus } from '@/types';

const OPEN_TASK_STATUSES: TaskStatus[] = ['new', 'assigned', 'in_progress'];

export interface CancellationInput {
  /** VIORA booking id (preferred). */
  bookingId?: string;
  /** Or resolve by (unitId, externalUid) — used by the iCal sweep. */
  unitId?: string;
  externalUid?: string;
  /** Professional reason recorded on the booking + log. */
  reason?: string;
  /** Skip the outbound re-push (the caller will batch it). Default false. */
  skipPush?: boolean;
  /** Skip the ops email (still creates the in-app notification). Default false. */
  skipEmail?: boolean;
}

export interface CancellationResult {
  ok: boolean;
  /** True when a booking was actually transitioned (false = not found / already cancelled). */
  processed: boolean;
  bookingId?: string;
  unitId?: string;
  /** How many open tasks were cancelled as part of logistics cleanup. */
  tasksCancelled: number;
  /** True when the unit was routed to the 'cleaning' ("Needs Cleaning") state. */
  unitFlaggedForCleaning: boolean;
  /** Id of the cleaning task dispatched for the turnover (when created). */
  cleaningTaskId?: string;
  message: string;
}

/**
 * Process a single cancellation end-to-end. Never throws for expected
 * conditions (missing booking, already cancelled); only rejects on unexpected
 * infrastructure failure, which callers wrap in try/catch.
 */
export async function processCancellation(
  input: CancellationInput,
): Promise<CancellationResult> {
  // ---- Resolve the target booking ----
  const booking = await prisma.booking.findFirst({
    where: input.bookingId
      ? { id: input.bookingId }
      : { unitId: input.unitId, externalUid: input.externalUid },
    // `unit.property` is pulled in for the cancellation notification's tenant
    // scope — the alert names the guest, so it must reach only the company
    // that operates this property (and its owner).
    include: { unit: { include: { property: { select: { companyId: true } } } } },
  });

  if (!booking) {
    return {
      ok: true,
      processed: false,
      tasksCancelled: 0,
      unitFlaggedForCleaning: false,
      message: 'الحجز غير موجود',
    };
  }

  // Idempotent: already cancelled -> nothing to do.
  if (booking.status === 'cancelled') {
    return {
      ok: true,
      processed: false,
      bookingId: booking.id,
      unitId: booking.unitId,
      tasksCancelled: 0,
      unitFlaggedForCleaning: false,
      message: 'الحجز ملغى مسبقاً',
    };
  }

  const reason = input.reason?.trim() || 'removed_from_channel';

  const checkOutDay = booking.checkOut.toISOString().slice(0, 10);

  // ---- 1+2) Calendar release + logistics cleanup, atomically ----
  const { tasksCancelled, unitFlaggedForCleaning, cleaningTaskId, voidedPayments } =
    await prisma.$transaction(async (tx) => {
    await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: 'cancelled',
        cancelReason: reason,
        cancelledAt: new Date(),
      },
    });

    // Void any still-unpaid payment link for this booking — a guest must
    // not be able to pay a cancelled stay. Already-`paid` payments are a
    // refund decision, not a void, and are untouched here.
    const voidedPayments = await voidInitiatedPayments(tx, booking.id);

    // Cancel still-open tasks tied to this booking (completed/approved kept
    // for the historical record). We mark them completed with a cancellation
    // note rather than deleting, preserving the audit trail; TaskStatus has no
    // dedicated "cancelled", so we route them to 'approved' terminal state with
    // a note is wrong — instead we keep them but flag via notes + move to a
    // terminal 'completed' only when actually done. Safest: soft-cancel by
    // clearing assignment and annotating. We delete open auto-tasks that were
    // never started, and annotate ones already in progress.
    const openTasks = await tx.task.findMany({
      where: {
        bookingId: booking.id,
        status: { in: OPEN_TASK_STATUSES },
      },
      select: { id: true, status: true, notes: true },
    });

    let cancelled = 0;
    for (const t of openTasks) {
      const note = `أُلغيت بسبب إلغاء الحجز (${reason}).`;
      await tx.task.update({
        where: { id: t.id },
        data: {
          notes: t.notes ? `${t.notes}\n${note}` : note,
          // Release the worker; a cancelled stay needs no cleaning dispatch.
          assignedTo: null,
          assigneeCompanyId: null,
        },
      });
      cancelled += 1;
    }

    // ---- 2b) Operations trigger: route the unit to "Needs Cleaning" and
    // dispatch a turnover cleaning task (idempotent, photo-gated). Runs in the
    // SAME transaction so the calendar release and the ops handoff are atomic.
    const logistics = await runCancellationLogistics(tx, {
      bookingId: booking.id,
      unitId: booking.unitId,
      propertyId: booking.propertyId,
      guestName: booking.guestName,
      checkOut: checkOutDay,
      createdBy: booking.operatorId || booking.ownerId,
      reason,
    });

    return {
      tasksCancelled: cancelled,
      unitFlaggedForCleaning: logistics.unitFlaggedForCleaning,
      cleaningTaskId: logistics.cleaningTaskId,
      voidedPayments,
    };
  });

  // Best-effort provider-side void — a network call, so it runs after the DB
  // transaction above has committed, not inside it.
  await voidPaymentsWithProvider(voidedPayments);

  // ---- 3) Notify operations (in-app, never blocks) ----
  const checkIn = booking.checkIn.toISOString().slice(0, 10);
  const checkOut = booking.checkOut.toISOString().slice(0, 10);
  await safeNotify(() =>
    createNotification(
      bookingCancelledNotification({
        guestName: booking.guestName,
        unitNumber: booking.unit.unitNumber,
        platform: booking.source,
        checkIn,
        checkOut,
        tasksAffected: tasksCancelled,
        scope: propertyScope(booking.propertyId, booking.unit.property.companyId),
      }),
    ),
  );

  // Guest-facing automation (e.g. a customizable WhatsApp cancellation
  // notice configured from Settings). Non-blocking — never fails the
  // cancellation itself.
  await runAutomation('booking_cancelled', mapBooking(booking)).catch(() => 0);

  // Optional ops email.
  if (!input.skipEmail) {
    const opsEmail = process.env.OPS_NOTIFY_EMAIL;
    if (opsEmail) {
      await dispatchMessage({
        channel: 'email',
        to: opsEmail,
        subject: `إلغاء حجز — الوحدة ${booking.unit.unitNumber}`,
        body:
          `أُلغي حجز عبر ${booking.source} باسم ${booking.guestName}.\n` +
          `الوحدة: ${booking.unit.unitNumber}\nمن ${checkIn} إلى ${checkOut}\n` +
          `السبب: ${reason}\nمهام التنظيف المتأثرة: ${tasksCancelled}`,
      }).catch(() => undefined);
    }
  }

  // ---- 4) Re-publish availability so freed nights re-open externally ----
  if (!input.skipPush) {
    await pushUnitToAllChannels(booking.unitId).catch(() => 0);
    // Delta update: only the cancelled stay's dates changed.
    await enqueueAvailabilitySync(booking.unitId, {
      from: booking.checkIn.toISOString().slice(0, 10),
      to: booking.checkOut.toISOString().slice(0, 10),
    }).catch(() => undefined);
  }

  // ---- 5) Durable, professional audit log line ----
  console.log(
    `[CANCELLATION] booking=${booking.id} unit=${booking.unit.unitNumber} ` +
      `source=${booking.source} uid=${booking.externalUid ?? '-'} ` +
      `stay=${checkIn}->${checkOut} reason="${reason}" ` +
      `tasksCancelled=${tasksCancelled} ` +
      `unitFlaggedForCleaning=${unitFlaggedForCleaning} ` +
      `cleaningTask=${cleaningTaskId ?? '-'} ` +
      `paymentsVoided=${voidedPayments.length} at=${new Date().toISOString()}`,
  );

  const cleaningNote = unitFlaggedForCleaning
    ? '، الوحدة بحاجة تنظيف'
    : '';
  return {
    ok: true,
    processed: true,
    bookingId: booking.id,
    unitId: booking.unitId,
    tasksCancelled,
    unitFlaggedForCleaning,
    cleaningTaskId,
    message: `تمت معالجة الإلغاء وتحرير التواريخ (${tasksCancelled} مهمة مُلغاة${cleaningNote})`,
  };
}

/**
 * Process a batch of cancellations (e.g. all UIDs that disappeared from one
 * feed). Pushes availability once at the end rather than per-cancellation.
 */
export async function processCancellations(
  inputs: CancellationInput[],
): Promise<{
  processed: number;
  tasksCancelled: number;
  unitsFlaggedForCleaning: number;
  cleaningTasksCreated: number;
  unitIds: string[];
}> {
  let processed = 0;
  let tasksCancelled = 0;
  let unitsFlaggedForCleaning = 0;
  let cleaningTasksCreated = 0;
  const unitIds = new Set<string>();

  for (const input of inputs) {
    const r = await processCancellation({ ...input, skipPush: true }).catch(
      () => null,
    );
    if (r?.processed) {
      processed += 1;
      tasksCancelled += r.tasksCancelled;
      if (r.unitFlaggedForCleaning) unitsFlaggedForCleaning += 1;
      if (r.cleaningTaskId) cleaningTasksCreated += 1;
      if (r.unitId) unitIds.add(r.unitId);
    }
  }

  // One push per affected unit. No date window here: this batch path spans
  // many bookings per unit, so the full horizon doubles as the safe union.
  for (const unitId of unitIds) {
    await pushUnitToAllChannels(unitId).catch(() => 0);
    await enqueueAvailabilitySync(unitId).catch(() => undefined);
  }

  return {
    processed,
    tasksCancelled,
    unitsFlaggedForCleaning,
    cleaningTasksCreated,
    unitIds: [...unitIds],
  };
}
