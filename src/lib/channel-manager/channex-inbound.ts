// VIORA — Channex inbound booking processor
//
// Turns a Channex booking_revision (fetched via GET /booking_revisions/:id —
// never GET /bookings, per Channex's own certification guidance) into a
// NormalizedExternalBooking and hands it to the same processInboundBooking()
// every other real-time channel (Almosafer today) already uses — same
// idempotency-by-externalUid, same conflict check, same notification/ARI-push
// side effects. Acks the revision ONLY after a successful save, matching
// Channex's best-practices guidance ("acknowledge only when you have
// successfully saved the booking").

import { prisma } from '@/lib/prisma';
import { processInboundBooking } from '@/lib/channels/inbound';
import type { NormalizedExternalBooking } from '@/lib/channels/external-booking';
import type { ChannexChannelManagerProvider, ChannexBookingRevision } from './providers/channex';
import type { BookingSource } from '@/types';

const OTA_SOURCE_MAP: Record<string, BookingSource> = {
  'booking.com': 'booking_com',
  airbnb: 'airbnb',
  agoda: 'agoda',
  expedia: 'expedia',
  vrbo: 'vrbo',
  homeaway: 'vrbo',
};

function mapOtaToSource(otaName: string | undefined): BookingSource {
  return OTA_SOURCE_MAP[(otaName || '').trim().toLowerCase()] ?? 'other';
}

function mapRevisionEvent(status: string | undefined): NormalizedExternalBooking['event'] {
  if (status === 'cancelled') return 'cancelled';
  if (status === 'modified') return 'updated';
  return 'created'; // 'new' and any unrecognized status default to created/upsert
}

/** Reverse-lookup the VIORA unit a Channex room_type_id maps to. */
export async function resolveUnitForRoomType(roomTypeId: string): Promise<string | null> {
  const mapping = await prisma.channexRoomMapping.findFirst({
    where: { channexRoomTypeId: roomTypeId },
    select: { unitId: true },
  });
  return mapping?.unitId ?? null;
}

/** Translate a Channex revision + resolved unitId into VIORA's canonical shape. */
export function toNormalizedBooking(
  revision: ChannexBookingRevision,
  unitId: string,
): { ok: true; booking: NormalizedExternalBooking } | { ok: false; error: string } {
  if (!revision.booking_id) return { ok: false, error: 'missing_booking_id' };

  const room = revision.rooms?.[0];
  const checkIn = room?.checkin_date || revision.arrival_date;
  const checkOut = room?.checkout_date || revision.departure_date;
  if (!checkIn || !checkOut) return { ok: false, error: 'missing_dates' };

  return {
    ok: true,
    booking: {
      externalUid: revision.booking_id,
      unitId,
      source: mapOtaToSource(revision.ota_name),
      event: mapRevisionEvent(revision.status),
      guestName: [revision.customer?.name, revision.customer?.surname].filter(Boolean).join(' ') || 'ضيف',
      guestPhone: revision.customer?.phone,
      guestEmail: revision.customer?.mail,
      checkIn,
      checkOut,
      totalAmount: revision.amount ? Math.round(Number(revision.amount)) : undefined,
      guestsCount: revision.occupancy?.adults || 1,
      cancelReason: revision.status === 'cancelled' ? 'cancelled_via_channex' : undefined,
      raw: revision,
    },
  };
}

export interface ChannexInboundResult {
  ok: boolean;
  action?: 'created' | 'updated' | 'cancelled' | 'skipped' | 'conflict' | 'error';
  bookingId?: string;
  acked: boolean;
  error?: string;
}

/**
 * Full pipeline: fetch the revision -> resolve the VIORA unit -> apply via
 * processInboundBooking() -> ack (only on success). Safe to call more than
 * once for the same revision id (webhook retries) — processInboundBooking is
 * idempotent on (unitId, externalUid=booking_id).
 */
export async function processChannexBookingRevision(
  revisionId: string,
  provider: ChannexChannelManagerProvider,
): Promise<ChannexInboundResult> {
  const rev = await provider.getBookingRevision(revisionId);
  if (!rev.ok) return { ok: false, acked: false, error: rev.error };

  const roomTypeId = rev.revision.rooms?.[0]?.room_type_id;
  const unitId = roomTypeId ? await resolveUnitForRoomType(roomTypeId) : null;
  if (!unitId) return { ok: false, acked: false, error: 'unmapped_room_type' };

  const normalized = toNormalizedBooking(rev.revision, unitId);
  if (!normalized.ok) return { ok: false, acked: false, error: normalized.error };

  const result = await processInboundBooking(normalized.booking);
  if (!result.ok) {
    return { ok: false, action: result.action, acked: false, error: result.message };
  }

  const ack = await provider.ackBookingRevision(revisionId);
  return { ok: true, action: result.action, bookingId: result.bookingId, acked: ack.ok, error: ack.error };
}
