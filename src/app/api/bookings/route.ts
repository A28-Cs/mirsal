// VIORA — Bookings collection API
//   GET  /api/bookings              -> list all bookings
//   GET  /api/bookings?unitId=...   -> bookings for one unit
//   POST /api/bookings              -> create a booking (server-side conflict check)

import { prisma } from '@/lib/prisma';
import { mapBooking } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import {
  getRequestScope,
  relationPropertyWhere,
  mergeWhere,
} from '@/lib/auth/scope';
import { checkBookingConflict, validateDates, computeNights } from '@/lib/availability';
import { runAutomation } from '@/lib/automation/engine';
import { pushUnitToAllChannels } from '@/lib/channels/push';
import { enqueueAvailabilitySync } from '@/lib/channel-manager/channex-sync';
import { resolveLockProvider } from '@/lib/locks/provider';
import { windowForType, typeLabelAr, deriveStatus, encodeExternalCodeId } from '@/lib/locks/codes';
import { dispatchMessage } from '@/lib/messages/send';
import {
  guestWelcomeSms,
  guestWelcomeSubject,
  guestWelcomeEmailHtml,
} from '@/lib/messages/templates';
import {
  createNotification,
  safeNotify,
  newBookingNotification,
  propertyScope,
  messageSentNotification,
} from '@/lib/notifications/create';
import type { Booking } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';
import { createPaymentLinkForBooking } from '@/lib/payments/create';
import { resolvePublicOrigin } from '@/lib/http/origin';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const url = new URL(req.url);
    const unitId = url.searchParams.get('unitId') ?? undefined;
    // Bookings are visible only when their property belongs to the tenant.
    const where = mergeWhere(
      unitId ? { unitId } : undefined,
      relationPropertyWhere(scope),
    );
    const rows = await prisma.booking.findMany({
      where,
      orderBy: { checkIn: 'desc' },
    });
    return ok(rows.map(mapBooking));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    const body = await parseBody<Partial<Booking>>(req);
    if (!body?.unitId || !body?.guestName || !body?.checkIn || !body?.checkOut) {
      return fail('missing_fields');
    }

    const dateError = validateDates(body.checkIn, body.checkOut);
    if (dateError) return fail(dateError);

    // Resolve the unit -> property/owner/operator chain so the booking is
    // fully linked even if the client only sent a unitId.
    const unit = await prisma.unit.findUnique({
      where: { id: body.unitId },
      include: { property: true, smartLock: true },
    });
    if (!unit) return fail('unit_not_found', 404);

    // Tenant guard: a non-admin may only book units inside their own company's
    // properties.
    if (scope && !scope.isAdmin) {
      if (!scope.companyId || unit.property.companyId !== scope.companyId) {
        return fail('forbidden', 403);
      }
    }

    // Server-side conflict check against existing blocking bookings on this unit.
    const existing = await prisma.booking.findMany({ where: { unitId: body.unitId } });
    const conflict = checkBookingConflict(existing.map(mapBooking), {
      unitId: body.unitId,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    });
    if (conflict.hasConflict) {
      return fail(conflict.reason || 'date_conflict', 409);
    }

    // If the unit has a smart lock, auto-mint a guest access code for the stay
    // so the booking's smartLockCode is a *real*, provisioned PIN rather than a
    // throwaway random number. Mock provider in dev; same call hits real
    // hardware in production (LOCK_PROVIDER env switch).
    let smartLockCode: string | null = body.smartLockCode ?? null;
    let guestCodeExternalId: string | null = null;
    if (unit.smartLock) {
      const provider = await resolveLockProvider();
      smartLockCode = provider.generateCode(4);
      const win = windowForType('guest', {
        start: new Date(body.checkIn),
        end: new Date(body.checkOut),
      });
      const provisioned = await provider.provisionCode({
        lockExternalId: unit.smartLock.externalId ?? undefined,
        code: smartLockCode,
        validFrom: win.validFrom,
        validTo: win.validTo,
        label: `${typeLabelAr('guest')} — ${body.guestName}`,
      });
      guestCodeExternalId = encodeExternalCodeId(
        unit.smartLock.externalId,
        provisioned.externalCodeId,
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.create({
        data: {
          ...(body.id ? { id: body.id } : {}),
          unitId: body.unitId!,
          propertyId: body.propertyId || unit.propertyId,
          ownerId: body.ownerId || unit.property.ownerId,
          // A property can currently have no confirmed operator (pending
          // assignment, or ended) — Booking.operatorId is a plain snapshot
          // column, so fall back to '' rather than null in that edge case
          // (matches guestPhone's convention below).
          operatorId: body.operatorId || unit.property.operatorId || '',
          guestName: body.guestName!,
          guestPhone: normalizePhoneForStorage(body.guestPhone ?? ''),
          guestEmail: body.guestEmail ?? null,
          source: body.source ?? 'manual',
          status: body.status ?? 'confirmed',
          checkIn: new Date(body.checkIn!),
          checkOut: new Date(body.checkOut!),
          totalAmount: body.totalAmount ?? 0,
          commission: body.commission ?? 0,
          // Duration: trust the client value when sent, else derive from dates.
          nightsCount: body.nightsCount ?? computeNights(body.checkIn!, body.checkOut!),
          guestsCount: body.guestsCount ?? 1,
          notes: body.notes ?? null,
          smartLockCode,
        },
      });

      // Persist the access code + audit log linked to this booking.
      if (unit.smartLock && smartLockCode) {
        const win = windowForType('guest', {
          start: new Date(body.checkIn!),
          end: new Date(body.checkOut!),
        });
        await tx.accessCode.create({
          data: {
            code: smartLockCode,
            label: `${typeLabelAr('guest')} — ${body.guestName}`,
            type: 'guest',
            status: deriveStatus(win.validFrom, win.validTo, false),
            validFrom: win.validFrom,
            validTo: win.validTo,
            lockId: unit.smartLock.id,
            bookingId: booking.id,
            issuedTo: body.guestName ?? null,
            externalCodeId: guestCodeExternalId,
          },
        });
        await tx.accessLog.create({
          data: {
            lockId: unit.smartLock.id,
            event: 'code_added',
            actorName: body.guestName ?? null,
            codeUsed: smartLockCode,
            note: `رمز ضيف تلقائي للحجز`,
          },
        });
      }

      return booking;
    });

    // ---- Side effects (never block / fail the booking) ----
    // 1) In-app notification for staff.
    await safeNotify(() =>
      createNotification(
        newBookingNotification({
          guestName: created.guestName,
          unitNumber: unit.unitNumber,
          checkIn: created.checkIn.toISOString().slice(0, 10),
          // Scoped to the booked property's operating company — this alert
          // names the guest, so it must not reach any other tenant.
          scope: propertyScope(created.propertyId, unit.property.companyId),
        }),
      ),
    );

    // 2) Guest welcome message (email + SMS + WhatsApp) with the smart-lock access code.
    // Fired in parallel — sequential awaits here (email, then SMS) previously
    // meant a slow/unresponsive channel could push this whole booking-create
    // response past the client's own request timeout, even though the
    // booking itself was already saved (dispatchMessage now also caps each
    // channel's own wait — see lib/messages/send.ts).
    const checkInStr = created.checkIn.toISOString().slice(0, 10);
    const checkOutStr = created.checkOut.toISOString().slice(0, 10);
    const sentChannels: string[] = [];
    const welcomeText = guestWelcomeSms({
      guestName: created.guestName,
      propertyName: unit.property.nameAr,
      unitNumber: unit.unitNumber,
      checkIn: checkInStr,
      checkOut: checkOutStr,
      accessCode: smartLockCode,
    });

    // SMS just needs the plain welcome text sent to the phone. WhatsApp for
    // this same event is handled by the customizable "booking_confirmed"
    // system automation rule (Settings → WhatsApp templates), fired below via
    // runAutomation('booking_created', ...) — kept out of this list so the
    // guest doesn't get two separate WhatsApp welcome messages.
    const [emailResult, smsResult] = await Promise.all([
      created.guestEmail
        ? dispatchMessage({
            channel: 'email',
            to: created.guestEmail,
            subject: guestWelcomeSubject(unit.property.nameAr),
            body: welcomeText,
            html: guestWelcomeEmailHtml({
              guestName: created.guestName,
              propertyName: unit.property.nameAr,
              unitNumber: unit.unitNumber,
              checkIn: checkInStr,
              checkOut: checkOutStr,
              accessCode: smartLockCode,
            }),
            bookingId: created.id,
          }).catch(() => ({ ok: false }) as { ok: boolean })
        : Promise.resolve(null),
      created.guestPhone
        ? dispatchMessage({
            channel: 'sms',
            to: created.guestPhone,
            body: welcomeText,
            bookingId: created.id,
          }).catch(() => ({ ok: false }) as { ok: boolean })
        : Promise.resolve(null),
    ]);
    if (emailResult?.ok) sentChannels.push('بريد');
    if (smsResult?.ok) sentChannels.push('SMS');

    // 3) Confirmation notification that the welcome message went out.
    if (sentChannels.length > 0) {
      await safeNotify(() =>
        createNotification(
          messageSentNotification({
            guestName: created.guestName,
            channels: sentChannels.join(' + '),
            scope: propertyScope(created.propertyId, unit.property.companyId),
          }),
        ),
      );
    }

    // 4) Auto payment link (client decision 2026-08-21): every DIRECT booking
    // gets its payment link minted and emailed to the guest the moment it is
    // created — no operator click needed. Only `manual` bookings qualify:
    // every other source is a distribution channel (Airbnb, Booking.com, …)
    // where the guest already paid the platform, so a Tap link would be a
    // double charge. Runs BEFORE the automation rules so a legacy
    // `send_payment_link` rule on booking_created finds the link already
    // there (409 active_link_exists) instead of minting a duplicate.
    // Best-effort: a gateway/email failure never fails the booking — the
    // operator can still create the link from the booking card.
    if (created.source === 'manual' && created.status !== 'cancelled' && created.totalAmount > 0) {
      await createPaymentLinkForBooking({
        bookingId: created.id,
        createdBy: scope?.userId ?? null,
        createdName: 'تلقائي عند إنشاء الحجز',
        baseUrl: resolvePublicOrigin(req),
      }).catch((err: unknown) => {
        console.error(`[bookings] auto payment link failed for ${created.id}:`, err);
        return null;
      });
    }

    const mappedCreated = mapBooking(created);

    // ---- Automation: fire 'booking_created' rules (custom rules, etc.) ----
    // Non-blocking. The native welcome message above is separate; the system
    // welcome rule ships disabled by default to avoid duplicate sends.
    await runAutomation('booking_created', mappedCreated).catch(() => 0);

    // ---- Bi-directional iCal: push fresh availability outward ----
    // Non-blocking: propagate the new stay to Airbnb/Booking.com/etc. so the
    // nights are blocked externally and can't be double-booked.
    await pushUnitToAllChannels(created.unitId).catch(() => 0);

    // ---- Real Channex ARI sync: queue the unit for an availability re-push,
    // scoped to the stay's own dates (Channex requires delta updates). ----
    await enqueueAvailabilitySync(created.unitId, {
      from: body.checkIn,
      to: body.checkOut,
    }).catch(() => undefined);

    return ok(mappedCreated, { status: 201 });
  });
}
