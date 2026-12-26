// VIORA — Cleaning automation on check-out
//
// Business rule (client, 2026-07): when a booking is checked out, a cleaning
// Task is created AUTOMATICALLY for the cleaning crew — independently of any
// user-configured automation rule. The task always requires PHOTO PROOF:
//   • a text description,
//   • a "before" (arrival) photo,
//   • an "after" (completion) photo,
// and it CANNOT be closed (marked completed / approved) until BOTH photos
// exist. The close-guard is enforced server-side in the task API
// (see requiresBeforeAfterPhotos / validateTaskCloseGuard below) so the
// invariant holds even if the UI is bypassed.
//
// This module is intentionally small and side-effect-focused so it can be
// called from the booking API on the checked_out transition and unit-tested
// in isolation.

import { prisma } from '@/lib/prisma';
import type { Booking, Task } from '@/types';

/**
 * The standard description stamped on an auto-created check-out cleaning task.
 * Kept as a helper so messaging stays consistent and is easy to localize.
 */
export function checkoutCleaningDescription(b: Pick<Booking, 'guestName' | 'checkOut'>): string {
  return (
    `تنظيف تلقائي بعد مغادرة الضيف «${b.guestName}» بتاريخ ${b.checkOut}. ` +
    `يجب رفع صورة «قبل» عند الوصول وصورة «بعد» عند الانتهاء — ` +
    `لا يمكن إغلاق المهمة قبل رفع الصورتين.`
  );
}

/**
 * Idempotently create the post-checkout cleaning task for a booking.
 *
 * Idempotency: if a cleaning task already exists for this booking we do NOT
 * create a duplicate (a booking may be toggled checked_out more than once, or
 * an automation rule may also create one). Returns the created task id, or null
 * when skipped/failed. NEVER throws — the caller (booking API) must not break.
 */
export async function createCheckoutCleaningTask(
  booking: Booking,
): Promise<{ created: boolean; taskId?: string; reason?: string }> {
  try {
    // Skip if a cleaning task for this booking already exists.
    const existing = await prisma.task.findFirst({
      where: { bookingId: booking.id, type: 'cleaning' },
      select: { id: true },
    });
    if (existing) {
      return { created: false, reason: 'already_exists' };
    }

    // Resolve the operating company for tenant isolation (property.companyId).
    const property = await prisma.property
      .findUnique({ where: { id: booking.propertyId }, select: { companyId: true } })
      .catch(() => null);

    // TaskAudit.actorId is a hard FK to users.id. Stamping the literal
    // 'system' matched no user, so the create threw a foreign-key violation
    // that the catch below swallowed: every checkout produced NO cleaning task
    // at all, silently. Resolve a real user, and fall back to creating the
    // task without an audit row rather than losing the task. Same fix as
    // lib/channels/logistics.ts and lib/automation/actions.ts.
    const actorId = booking.operatorId || booking.ownerId;
    const actor = actorId
      ? await prisma.user
          .findUnique({ where: { id: actorId }, select: { id: true, name: true, role: true } })
          .catch(() => null)
      : null;

    const auditLog = actor
      ? {
          create: [
            {
              action: 'created' as const,
              toStatus: 'new' as const,
              actorId: actor.id,
              actorName: `${actor.name} — عبر أتمتة النظافة`,
              actorRole: actor.role,
              note: 'إنشاء تلقائي عند تسجيل مغادرة الضيف — يتطلب صورتي «قبل» و«بعد».',
            },
          ],
        }
      : undefined;

    const task = await prisma.task.create({
      data: {
        type: 'cleaning',
        unitId: booking.unitId,
        propertyId: booking.propertyId,
        bookingId: booking.id,
        status: 'new',
        priority: 'high',
        title: 'تنظيف بعد مغادرة الضيف',
        description: checkoutCleaningDescription(booking),
        companyId: property?.companyId ?? null,
        scheduledDate: new Date(booking.checkOut),
        createdBy: booking.operatorId || booking.ownerId,
        ...(auditLog ? { auditLog } : {}),
      },
      select: { id: true },
    });

    return { created: true, taskId: task.id };
  } catch (e) {
    // Never break the checkout — but never fail silently either: this used to
    // return a reason nobody read while the crew was never dispatched.
    const reason = e instanceof Error ? e.message : 'unknown_error';
    console.error(
      `[cleaning] checkout task NOT created for booking=${booking.id}: ${reason}`,
    );
    return { created: false, reason };
  }
}

/**
 * Whether a task type requires before+after photo proof to be closed.
 * Cleaning (and maintenance) tasks are photo-gated.
 */
export function requiresBeforeAfterPhotos(type: Task['type']): boolean {
  return type === 'cleaning' || type === 'maintenance';
}

/**
 * Close-guard: given the resulting status and the photo arrays, decide whether
 * the transition into a "closing" status (completed/approved) is allowed.
 *
 * Returns an Arabic error string when the guard blocks the transition, or null
 * when the transition is permitted.
 */
export function validateTaskCloseGuard(input: {
  type: Task['type'];
  nextStatus: Task['status'];
  photoBefore: string[];
  photoAfter: string[];
}): string | null {
  const closing = input.nextStatus === 'completed' || input.nextStatus === 'approved';
  if (!closing) return null;
  if (!requiresBeforeAfterPhotos(input.type)) return null;

  const hasBefore = (input.photoBefore?.length ?? 0) > 0;
  const hasAfter = (input.photoAfter?.length ?? 0) > 0;

  if (!hasBefore && !hasAfter) {
    return 'لا يمكن إغلاق المهمة قبل رفع صورة «قبل» وصورة «بعد».';
  }
  if (!hasBefore) {
    return 'لا يمكن إغلاق المهمة: صورة «قبل» مفقودة.';
  }
  if (!hasAfter) {
    return 'لا يمكن إغلاق المهمة: صورة «بعد» مفقودة.';
  }
  return null;
}
