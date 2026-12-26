import { NextRequest } from 'next/server';
import { generateUnitICal } from '@/lib/ical';
import { getBookingsForUnit, getUnitLabel, getUnitRate } from '@/lib/server-data';

// Force dynamic so external channels always get a fresh feed.
export const dynamic = 'force-dynamic';

/**
 * GET /api/ical/[unitId]
 *
 * Public iCalendar (RFC 5545) availability feed for a single unit.
 * External channels (Airbnb, Booking.com, Agoda, Vrbo...) subscribe to this
 * URL to learn which nights are already booked in VIORA and block them.
 *
 * In production, getBookingsForUnit() is the single seam to swap the mock
 * seed for a real database/ORM query.
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ unitId: string }> },
) {
  const { unitId } = await ctx.params;

  const bookings = await getBookingsForUnit(unitId);
  const label = await getUnitLabel(unitId);
  // Price Sync: embed the unit's nightly rate as a calendar-level property so
  // channels/readers consuming this feed also pick up the current rate.
  const ratePerNight = await getUnitRate(unitId);
  const ics = generateUnitICal(label, unitId, bookings, { ratePerNight });

  return new Response(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="viora-${unitId}.ics"`,
      'Cache-Control': 'no-cache, must-revalidate',
    },
  });
}
