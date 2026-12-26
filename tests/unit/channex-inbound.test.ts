import { describe, it, expect, beforeEach, vi } from 'vitest';

const roomMappings = new Map<string, { unitId: string }>();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channexRoomMapping: {
      findFirst: vi.fn(async ({ where }: any) => {
        const m = roomMappings.get(where.channexRoomTypeId);
        return m ? { unitId: m.unitId } : null;
      }),
    },
  },
}));

const processInboundBookingMock = vi.fn();
vi.mock('@/lib/channels/inbound', () => ({
  processInboundBooking: (...args: unknown[]) => processInboundBookingMock(...args),
}));

import {
  toNormalizedBooking,
  resolveUnitForRoomType,
  processChannexBookingRevision,
} from '@/lib/channel-manager/channex-inbound';
import type { ChannexBookingRevision, ChannexChannelManagerProvider } from '@/lib/channel-manager/providers/channex';

beforeEach(() => {
  roomMappings.clear();
  processInboundBookingMock.mockReset();
});

function baseRevision(overrides: Partial<ChannexBookingRevision> = {}): ChannexBookingRevision {
  return {
    id: 'rev-1',
    booking_id: 'bk-1',
    status: 'new',
    ota_name: 'Booking.com',
    arrival_date: '2026-11-21',
    departure_date: '2026-11-22',
    amount: '333.00',
    occupancy: { adults: 2 },
    customer: { name: 'John', surname: 'Doe', phone: '+1555', mail: 'j@example.com' },
    rooms: [{ room_type_id: 'room-1', checkin_date: '2026-11-21', checkout_date: '2026-11-22' }],
    ...overrides,
  };
}

describe('toNormalizedBooking', () => {
  it('maps a new revision to a created event with the right OTA source', () => {
    const r = toNormalizedBooking(baseRevision(), 'unit-1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.booking).toMatchObject({
      externalUid: 'bk-1',
      unitId: 'unit-1',
      source: 'booking_com',
      event: 'created',
      guestName: 'John Doe',
      guestPhone: '+1555',
      guestEmail: 'j@example.com',
      checkIn: '2026-11-21',
      checkOut: '2026-11-22',
      totalAmount: 333,
      guestsCount: 2,
    });
  });

  it('maps status=modified to event=updated', () => {
    const r = toNormalizedBooking(baseRevision({ status: 'modified' }), 'unit-1');
    expect(r.ok && r.booking.event).toBe('updated');
  });

  it('maps status=cancelled to event=cancelled with a cancel reason', () => {
    const r = toNormalizedBooking(baseRevision({ status: 'cancelled' }), 'unit-1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.booking.event).toBe('cancelled');
    expect(r.booking.cancelReason).toBe('cancelled_via_channex');
  });

  it('falls back to source "other" for an unrecognized OTA', () => {
    const r = toNormalizedBooking(baseRevision({ ota_name: 'SomeNewOTA' }), 'unit-1');
    expect(r.ok && r.booking.source).toBe('other');
  });

  it('maps Vrbo/HomeAway to the vrbo source', () => {
    const r = toNormalizedBooking(baseRevision({ ota_name: 'HomeAway' }), 'unit-1');
    expect(r.ok && r.booking.source).toBe('vrbo');
  });

  it('fails without a booking_id', () => {
    const r = toNormalizedBooking(baseRevision({ booking_id: undefined }), 'unit-1');
    expect(r).toEqual({ ok: false, error: 'missing_booking_id' });
  });

  it('fails without resolvable dates', () => {
    const r = toNormalizedBooking(
      baseRevision({ rooms: [{ room_type_id: 'room-1' }], arrival_date: undefined, departure_date: undefined }),
      'unit-1',
    );
    expect(r).toEqual({ ok: false, error: 'missing_dates' });
  });
});

describe('resolveUnitForRoomType', () => {
  it('returns null when no mapping exists', async () => {
    expect(await resolveUnitForRoomType('room-x')).toBeNull();
  });
  it('returns the mapped unit id', async () => {
    roomMappings.set('room-1', { unitId: 'unit-1' });
    expect(await resolveUnitForRoomType('room-1')).toBe('unit-1');
  });
});

describe('processChannexBookingRevision', () => {
  function fakeProvider(overrides: Partial<Record<string, unknown>> = {}) {
    return {
      getBookingRevision: vi.fn(async () => ({ ok: true, revision: baseRevision() })),
      ackBookingRevision: vi.fn(async () => ({ ok: true })),
      ...overrides,
    } as unknown as ChannexChannelManagerProvider;
  }

  it('fails without acking when the room type is unmapped', async () => {
    const provider = fakeProvider();
    const r = await processChannexBookingRevision('rev-1', provider);
    expect(r).toEqual({ ok: false, acked: false, error: 'unmapped_room_type' });
    expect(processInboundBookingMock).not.toHaveBeenCalled();
    expect((provider.ackBookingRevision as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
  });

  it('applies the booking and acks on success', async () => {
    roomMappings.set('room-1', { unitId: 'unit-1' });
    processInboundBookingMock.mockResolvedValue({ ok: true, action: 'created', bookingId: 'b-1', message: 'ok' });
    const provider = fakeProvider();

    const r = await processChannexBookingRevision('rev-1', provider);

    expect(r).toEqual({ ok: true, action: 'created', bookingId: 'b-1', acked: true, error: undefined });
    expect(processInboundBookingMock).toHaveBeenCalledWith(
      expect.objectContaining({ externalUid: 'bk-1', unitId: 'unit-1', event: 'created' }),
    );
    expect((provider.ackBookingRevision as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('rev-1');
  });

  it('does NOT ack when processInboundBooking reports a conflict', async () => {
    roomMappings.set('room-1', { unitId: 'unit-1' });
    processInboundBookingMock.mockResolvedValue({ ok: false, action: 'conflict', message: 'تعارض في التواريخ' });
    const provider = fakeProvider();

    const r = await processChannexBookingRevision('rev-1', provider);

    expect(r.ok).toBe(false);
    expect(r.acked).toBe(false);
    expect((provider.ackBookingRevision as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
  });

  it('propagates a getBookingRevision failure without acking', async () => {
    const provider = fakeProvider({
      getBookingRevision: vi.fn(async () => ({ ok: false, error: 'http_404' })),
    });
    const r = await processChannexBookingRevision('rev-1', provider);
    expect(r).toEqual({ ok: false, acked: false, error: 'http_404' });
  });
});
