// VIORA — Single booking API
//   PATCH  /api/bookings/:id   -> update (re-checks date conflict if dates change)
//   DELETE /api/bookings/:id   -> delete

import { prisma } from '@/lib/prisma';
import { mapBooking } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { checkBookingConflict, validateDates, computeNights } from '@/lib/availability';
import { runAutomation, statusChangeTrigger } from '@/lib/automation/engine';
import { createCheckoutCleaningTask } from '@/lib/automation/cleaning';
import { pushUnitToAllChannels } from '@/lib/channels/push';
import { enqueueAvailabilitySync } from '@/lib/channel-manager/channex-sync';
import { getRequestScope } from '@/lib/auth/scope';
import { voidInitiatedPayments, voidPaymentsWithProvider, voidStaleLinks } from '@/lib/payments/void';
import { summarizeBookingPayments } from '@/lib/payments/amounts';
import type { Booking } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const body = await parseBody<Partial<Booking>>(req);
    if (!body) return fail('invalid_body');

    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const current = await prisma.booking.findUnique({
      where: { id },
      include: { property: { select: { companyId: true, ownerId: true } } },
    });
    if (!current) return fail('not_found', 404);
    if (!scope.isAdmin && (!scope.companyId || current.property.companyId !== scope.companyId)) {
      return fail('forbidden', 403);
    }

    // Resolve the effective dates and the effective (possibly new) unit. A
    // transfer is any PATCH that sets a unitId different from the current one.
    const newCheckIn = body.checkIn ?? current.checkIn.toISOString().slice(0, 10);
    const newCheckOut = body.checkOut ?? current.checkOut.toISOString().slice(0, 10);
    const targetUnitId = body.unitId ?? current.unitId;
    const datesChanged = Boolean(body.checkIn || body.checkOut);
    const unitChanged = targetUnitId !== current.unitId;

    // Re-validate + re-check conflicts whenever the dates OR the unit change.
    // On a transfer we MUST validate the TARGET unit for the ENTIRE duration —
    // never the old unit — otherwise a move could double-book the new unit.
    if (datesChanged || unitChanged) {
      const dateError = validateDates(newCheckIn, newCheckOut);
      if (dateError) return fail(dateError);

      // If moving to a new unit, make sure it exists and inherit its property.
      let targetPropertyId = current.propertyId;
      if (unitChanged) {
        const targetUnit = await prisma.unit.findUnique({
          where: { id: targetUnitId },
          select: { id: true, propertyId: true },
        });
        if (!targetUnit) return fail('unit_not_found', 404);
        targetPropertyId = targetUnit.propertyId;
      }

      const others = await prisma.booking.findMany({
        where: { unitId: targetUnitId, NOT: { id } },
      });
      const conflict = checkBookingConflict(others.map(mapBooking), {
        unitId: targetUnitId,
        checkIn: newCheckIn,
        checkOut: newCheckOut,
        ignoreBookingId: id,
      });
      if (conflict.hasConflict) return fail(conflict.reason || 'date_conflict', 409);

      // Stash the resolved property so the update below can move it along.
      (body as Partial<Booking>).propertyId = targetPropertyId;
    }

    // ---- Price / duration re-calculation ----
    // When the stay length changes (check-out and/or check-in moved) or the
    // booking is transferred, recompute nights and, unless the caller sent an
    // explicit totalAmount, recompute the price from the unit's nightly rate.
    const recalcNights = computeNights(newCheckIn, newCheckOut);
    let recalcTotal: number | undefined;
    let recalcCommission: number | undefined;
    // Set when the stay/unit changed but the unit has no pricePerNight to
    // recompute from — totalAmount is left untouched (stale) and the caller
    // must be told so a human can set the new price manually.
    let priceRecalcWarning = false;
    if ((datesChanged || unitChanged) && body.totalAmount === undefined) {
      const rateUnit = await prisma.unit.findUnique({
        where: { id: targetUnitId },
        select: { pricePerNight: true },
      });
      if (rateUnit && rateUnit.pricePerNight > 0) {
        recalcTotal = recalcNights * rateUnit.pricePerNight;
        recalcCommission = Math.round(recalcTotal * 0.15);
      } else {
        priceRecalcWarning = true;
      }
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        ...(body.guestName !== undefined ? { guestName: body.guestName } : {}),
        ...(body.guestPhone !== undefined ? { guestPhone: normalizePhoneForStorage(body.guestPhone) } : {}),
        ...(body.guestEmail !== undefined ? { guestEmail: body.guestEmail } : {}),
        ...(body.source !== undefined ? { source: body.source } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.checkIn !== undefined ? { checkIn: new Date(body.checkIn) } : {}),
        ...(body.checkOut !== undefined ? { checkOut: new Date(body.checkOut) } : {}),
        // Transfer: move the booking to the new unit + its parent property.
        ...(unitChanged ? { unitId: targetUnitId, propertyId: body.propertyId } : {}),
        // Explicit price wins; otherwise use the recalculated price when dates
        // or unit changed.
        ...(body.totalAmount !== undefined
          ? { totalAmount: body.totalAmount }
          : recalcTotal !== undefined
            ? { totalAmount: recalcTotal }
            : {}),
        ...(body.commission !== undefined
          ? { commission: body.commission }
          : recalcCommission !== undefined
            ? { commission: recalcCommission }
            : {}),
        // Duration always tracks the effective dates.
        ...(datesChanged || body.nightsCount !== undefined
          ? { nightsCount: body.nightsCount ?? recalcNights }
          : {}),
        ...(body.guestsCount !== undefined ? { guestsCount: body.guestsCount } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.smartLockCode !== undefined ? { smartLockCode: body.smartLockCode } : {}),
      },
    });

    const mapped = mapBooking(updated);
    if (priceRecalcWarning) {
      mapped.priceRecalcWarning = true;
    }

    // ---- Overpayment reconciliation ----
    // If this PATCH changed the effective total, check it against what's
    // already been paid. `summarizeBookingPayments`'s remainingMinor alone
    // clamps to 0 and hides an overpay (e.g. total discounted after full
    // payment); surface it explicitly here so the caller can show a one-time
    // warning. The persistent version of this same signal (overpaidMinor) is
    // available on every read via summarizeBookingPayments — this API field
    // is just the "something changed just now" nudge.
    const effectiveTotal = body.totalAmount ?? recalcTotal ?? current.totalAmount;
    if (effectiveTotal !== current.totalAmount) {
      const paidPayments = await prisma.payment.findMany({
        where: { bookingId: id, status: 'paid' },
        select: { amount: true, status: true },
      });
      const summary = summarizeBookingPayments(effectiveTotal, paidPayments);
      mapped.paymentWarning =
        summary.overpaidMinor > 0
          ? { totalMinor: summary.totalMinor, paidMinor: summary.paidMinor, overpaidMinor: summary.overpaidMinor }
          : null;
      // A live link was minted for the OLD balance — it would now collect the
      // wrong amount and (one link per booking) block minting the right one.
      const stale = await voidStaleLinks(prisma, id, effectiveTotal);
      await voidPaymentsWithProvider(stale);
    }

    // ---- Automation: fire rules when the booking status transitions ----
    // Non-blocking: a failing rule must never break the update.
    if (body.status !== undefined && body.status !== current.status) {
      const trigger = statusChangeTrigger(current.status, body.status);
      if (trigger) {
        await runAutomation(trigger, mapped).catch(() => 0);
      }

      // Built-in cleaning automation: on check-out, ALWAYS create a cleaning
      // task for the crew (idempotent, independent of user-defined rules). The
      // task requires before+after photos and cannot be closed without both.
      if (body.status === 'checked_out') {
        await createCheckoutCleaningTask(mapped).catch(() => null);
      }

      // A cancelled booking must not leave a still-payable link behind — void
      // any not-yet-paid Payment for it. Already-`paid` payments are a refund
      // decision, not a void, and are untouched (see @/lib/payments/void).
      if (body.status === 'cancelled') {
        const voided = await voidInitiatedPayments(prisma, id);
        await voidPaymentsWithProvider(voided);
      }
    }

    // ---- Automation: fire rules when the stay's dates (or unit) change ----
    // Independent of the status-change block above — a pure date edit never
    // touches `status`, but the guest still needs to hear their stay moved.
    if (datesChanged || unitChanged) {
      await runAutomation('booking_dates_changed', mapped).catch(() => 0);
    }

    // ---- Bi-directional iCal: push fresh availability outward ----
    // On a transfer, both the old and the new unit's calendars changed.
    await pushUnitToAllChannels(mapped.unitId).catch(() => 0);
    if (unitChanged) {
      await pushUnitToAllChannels(current.unitId).catch(() => 0);
    }

    // ---- Real Channex ARI sync: same "which units changed" as the iCal push,
    // but scoped to the affected dates only (Channex requires delta updates).
    // A date move affects both the old stay (freed) and the new stay (blocked),
    // so the new unit's window is the union of the two ranges. ----
    const oldFrom = current.checkIn.toISOString().slice(0, 10);
    const oldTo = current.checkOut.toISOString().slice(0, 10);
    await enqueueAvailabilitySync(mapped.unitId, {
      from: unitChanged || oldFrom > newCheckIn ? newCheckIn : oldFrom,
      to: unitChanged || oldTo < newCheckOut ? newCheckOut : oldTo,
    }).catch(() => undefined);
    if (unitChanged) {
      // The old unit only frees the original stay's dates.
      await enqueueAvailabilitySync(current.unitId, { from: oldFrom, to: oldTo }).catch(
        () => undefined,
      );
    }

    return ok(mapped);
  });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const existing = await prisma.booking.findUnique({
      where: { id },
      select: {
        unitId: true,
        checkIn: true,
        checkOut: true,
        property: { select: { companyId: true, ownerId: true } },
      },
    });
    if (!existing) return fail('not_found', 404);
    if (!scope.isAdmin && (!scope.companyId || existing.property.companyId !== scope.companyId)) {
      return fail('forbidden', 403);
    }

    // A booking with money already tied to it (a paid Payment, or ANY
    // Transaction — including a pre-migration manual cash entry with no
    // backing Payment) must not be silently deleted: the FK is ON DELETE
    // SET NULL, so the financial rows would survive but their link to this
    // booking would be severed with no record and no warning. Require an
    // explicit ?force=true once the operator has seen the counts.
    const force = new URL(req.url).searchParams.get('force') === 'true';
    if (!force) {
      const [paidPayments, transactions] = await Promise.all([
        prisma.payment.count({ where: { bookingId: id, status: 'paid' } }),
        prisma.transaction.count({ where: { bookingId: id } }),
      ]);
      if (paidPayments > 0 || transactions > 0) {
        return fail('booking_has_financial_records', 409, { paidPayments, transactions });
      }
    }

    await prisma.booking.delete({ where: { id } });
    // Bi-directional iCal: the freed nights must be released externally too.
    await pushUnitToAllChannels(existing.unitId).catch(() => 0);
    // Delta update: only the deleted stay's dates changed (they're now free).
    await enqueueAvailabilitySync(existing.unitId, {
      from: existing.checkIn.toISOString().slice(0, 10),
      to: existing.checkOut.toISOString().slice(0, 10),
    }).catch(() => undefined);
    return ok({ id });
  });
}
