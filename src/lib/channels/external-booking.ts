// VIORA — Normalized external-booking model.
//
// Every real-time channel (Almosafer today; more later) and every webhook
// payload is normalized into this single shape before it touches the rest of
// the system. Keeping one canonical model means the webhook listener, the
// booking-import path and the cancellation engine all speak the same language
// regardless of which OTA a booking originated from.

import type { BookingSource } from '@/types';

/** The lifecycle event a channel is telling us about. */
export type ExternalBookingEvent = 'created' | 'updated' | 'cancelled';

/**
 * A booking as reported by an external channel, mapped onto VIORA concepts.
 * Dates are plain YYYY-MM-DD (check-out exclusive, matching our iCal model).
 */
export interface NormalizedExternalBooking {
  /** Stable per-channel identifier used for idempotent upsert + cancel match. */
  externalUid: string;
  /** Which VIORA unit this booking belongs to. */
  unitId: string;
  /** Booking source recorded on the VIORA booking row. */
  source: BookingSource;
  /** The event being reported. */
  event: ExternalBookingEvent;
  guestName: string;
  guestPhone?: string;
  guestEmail?: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD (exclusive)
  /** Total amount in SAR major units, when the channel provides it. */
  totalAmount?: number;
  guestsCount?: number;
  /** Free-text cancellation reason (only for `event: 'cancelled'`). */
  cancelReason?: string;
  /** The raw payload, retained for audit/debugging. */
  raw?: unknown;
}

/** A booking validation issue (bad dates, missing unit, etc.). */
export interface ExternalBookingValidationError {
  field: string;
  message: string;
}

/**
 * Validate a normalized external booking. Returns an array of problems
 * (empty when valid). Pure — no I/O — so it is trivially unit-testable.
 */
export function validateExternalBooking(
  b: Partial<NormalizedExternalBooking>,
): ExternalBookingValidationError[] {
  const errs: ExternalBookingValidationError[] = [];
  if (!b.externalUid) errs.push({ field: 'externalUid', message: 'مطلوب' });
  if (!b.unitId) errs.push({ field: 'unitId', message: 'مطلوب' });
  if (!b.event) errs.push({ field: 'event', message: 'مطلوب' });

  // Cancellations only need the identity fields above.
  if (b.event === 'cancelled') return errs;

  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!b.checkIn || !dateRe.test(b.checkIn))
    errs.push({ field: 'checkIn', message: 'تاريخ وصول غير صالح' });
  if (!b.checkOut || !dateRe.test(b.checkOut))
    errs.push({ field: 'checkOut', message: 'تاريخ مغادرة غير صالح' });
  if (b.checkIn && b.checkOut && dateRe.test(b.checkIn) && dateRe.test(b.checkOut)) {
    if (b.checkIn >= b.checkOut)
      errs.push({ field: 'checkOut', message: 'المغادرة يجب أن تكون بعد الوصول' });
  }
  if (!b.guestName) errs.push({ field: 'guestName', message: 'اسم الضيف مطلوب' });
  return errs;
}
