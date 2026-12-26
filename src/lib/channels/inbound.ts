// VIORA — Inbound external-booking processor (real-time API/webhook).
//
// Takes a NormalizedExternalBooking (from any channel) and applies it to VIORA:
//   • created / updated -> upsert a blocking booking (idempotent on
//     (unitId, externalUid)), after a server-side conflict check, then push
//     fresh availability outward and notify ops.
//   • cancelled         -> delegate to the Cancellation Processing Engine.
//
// This is the shared core behind the webhook listener so every real-time
// channel behaves identically.

import { prisma } from '@/lib/prisma';
import { mapBooking } from '@/lib/data/mappers';
import { checkBookingConflict, computeNights } from '@/lib/availability';
import { normalizePhoneForStorage } from '@/lib/phone';
import { pushUnitToAllChannels } from '@/lib/channels/push';
import { enqueueAvailabilitySync } from '@/lib/channel-manager/channex-sync';
import {
  createNotification,
  safeNotify,
  channelBookingNewNotification,
  propertyScope,
} from '@/lib/notifications/create';
import { processCancellation } from '@/lib/channels/cancellation-engine';
import { runAutomation } from '@/lib/automation/engine';
import { validateExternalBooking } from '@/lib/channels/external-booking';
import type { NormalizedExternalBooking } from '@/lib/channels/external-booking';

export interface InboundResult {
  ok: boolean;
  action: 'created' | 'updated' | 'cancelled' | 'skipped' | 'conflict' | 'error';
  bookingId?: string;
  message: string;
}

/**
 * Apply one normalized external booking. Idempotent and safe to call for
 * webhook retries. Never throws for expected conditions.
 */
export async function processInboundBooking(
  b: NormalizedExternalBooking,
): Promise<InboundResult> {
  const problems = validateExternalBooking(b);
  if (problems.length > 0) {
    return {
      ok: false,
      action: 'error',
      message: `بيانات غير صالحة: ${problems.map((p) => p.field).join(', ')}`,
    };
  }

  // ---- Cancellation -> dedicated engine ----
  if (b.event === 'cancelled') {
    const r = await processCancellation({
      unitId: b.unitId,
      externalUid: b.externalUid,
      reason: b.cancelReason || 'cancelled_via_api',
    });
    return {
      ok: r.ok,
      action: r.processed ? 'cancelled' : 'skipped',
      bookingId: r.bookingId,
      message: r.message,
    };
  }

  // ---- Create / update ----
  const unit = await prisma.unit.findUnique({
    where: { id: b.unitId },
    include: { property: true },
  });
  if (!unit) {
    return { ok: false, action: 'error', message: 'الوحدة غير موجودة' };
  }

  const nights = computeNights(b.checkIn, b.checkOut);

  // Does a booking with this external UID already exist? (update path)
  const existingSame = await prisma.booking.findFirst({
    where: { unitId: b.unitId, externalUid: b.externalUid },
  });

  // Conflict check against OTHER blocking bookings on the unit (exclude self).
  const otherBookings = await prisma.booking.findMany({
    where: { unitId: b.unitId, NOT: existingSame ? { id: existingSame.id } : undefined },
  });
  const conflict = checkBookingConflict(otherBookings.map(mapBooking), {
    unitId: b.unitId,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
  });
  if (conflict.hasConflict) {
    return {
      ok: false,
      action: 'conflict',
      message: conflict.reason || 'تعارض في التواريخ',
    };
  }

  const data = {
    guestName: b.guestName,
    // OTAs send whatever the guest typed on their side; normalise here, the one
    // path every channel's bookings land through, so the number is dialable.
    guestPhone: normalizePhoneForStorage(b.guestPhone ?? ''),
    guestEmail: b.guestEmail ?? null,
    checkIn: new Date(b.checkIn),
    checkOut: new Date(b.checkOut),
    totalAmount: b.totalAmount ?? 0,
    nightsCount: nights,
    guestsCount: b.guestsCount ?? 1,
    // Re-confirm on update in case it was previously cancelled and rebooked.
    status: 'confirmed' as const,
    cancelReason: null,
    cancelledAt: null,
  };

  let bookingId: string;
  let action: 'created' | 'updated';
  let createdBooking: Awaited<ReturnType<typeof prisma.booking.create>> | null = null;

  if (existingSame) {
    const updated = await prisma.booking.update({
      where: { id: existingSame.id },
      data,
    });
    bookingId = updated.id;
    action = 'updated';
  } else {
    const created = await prisma.booking.create({
      data: {
        ...data,
        unitId: b.unitId,
        propertyId: unit.propertyId,
        ownerId: unit.property.ownerId,
        // See the same fallback in api/bookings/route.ts — a property can
        // currently have no confirmed operator.
        operatorId: unit.property.operatorId ?? '',
        source: b.source,
        externalUid: b.externalUid,
      },
    });
    bookingId = created.id;
    action = 'created';
    createdBooking = created;
  }

  // ---- Side effects (non-blocking) ----
  if (action === 'created' && createdBooking) {
    // Guests arriving from Airbnb/Booking.com are exactly the population the
    // automation rules target, but this path used to skip the engine entirely
    // — only bookings typed into the dashboard ever fired 'booking_created'.
    await runAutomation('booking_created', mapBooking(createdBooking)).catch(() => 0);
  }
  if (action === 'created') {
    await safeNotify(() =>
      createNotification(
        channelBookingNewNotification({
          guestName: b.guestName,
          unitNumber: unit.unitNumber,
          platform: b.source,
          checkIn: b.checkIn,
          scope: propertyScope(unit.propertyId, unit.property.companyId),
        }),
      ),
    );
  }

  // Push fresh availability outward so the new/updated stay blocks other channels.
  await pushUnitToAllChannels(b.unitId).catch(() => 0);
  // Delta update: only the imported stay's dates changed.
  await enqueueAvailabilitySync(b.unitId, {
    from: b.checkIn.slice(0, 10),
    to: b.checkOut.slice(0, 10),
  }).catch(() => undefined);

  return {
    ok: true,
    action,
    bookingId,
    message:
      action === 'created'
        ? 'تم إنشاء الحجز من القناة وتحديث التوفر'
        : 'تم تحديث الحجز من القناة وتحديث التوفر',
  };
}
