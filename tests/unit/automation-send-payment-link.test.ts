// VIORA — `send_payment_link` automation action.
//
// Lets an operator wire "as soon as a booking is created, generate a Tap
// payment link and send it to the guest" as a booking_created automation
// rule, reusing the exact same createPaymentLinkForBooking() logic the
// manual "إنشاء رابط دفع" button in Payments/Bookings already calls — see
// src/lib/payments/create.ts.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Booking } from '@/types';

const { createPaymentLinkForBooking } = vi.hoisted(() => ({
  createPaymentLinkForBooking: vi.fn(),
}));

vi.mock('@/lib/payments/create', () => ({ createPaymentLinkForBooking }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/messages/send', () => ({ dispatchMessage: vi.fn() }));
vi.mock('@/lib/notifications/create', () => ({
  createNotification: vi.fn(),
  safeNotify: vi.fn(async (fn: () => unknown) => fn()),
}));

import { ACTION_MAP } from '@/lib/automation/actions';

const booking: Booking = {
  id: 'b1',
  unitId: 'u1',
  propertyId: 'p1',
  ownerId: 'own1',
  operatorId: 'op1',
  guestName: 'ضيف تجريبي',
  guestPhone: '0500000000',
  guestEmail: 'guest@example.com',
  source: 'manual',
  status: 'confirmed',
  checkIn: '2026-08-20',
  checkOut: '2026-08-22',
  totalAmount: 1000,
  commission: 150,
  createdAt: '2026-08-12',
};

describe('automation action: send_payment_link', () => {
  beforeEach(() => {
    createPaymentLinkForBooking.mockReset();
  });

  it('is registered under the expected type', () => {
    expect(ACTION_MAP.send_payment_link).toBeTruthy();
  });

  it('creates + sends a link for the outstanding balance, with no amount', async () => {
    createPaymentLinkForBooking.mockResolvedValue({
      ok: true,
      payment: { id: 'pay1' },
      sentChannels: ['SMS', 'بريد'],
    });

    const result = await ACTION_MAP.send_payment_link.execute({ booking, params: {} });

    expect(result.ok).toBe(true);
    expect(result.detail).toContain('SMS');
    expect(createPaymentLinkForBooking).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: 'b1', amount: undefined, createdName: 'الأتمتة' }),
    );
    // A payment link is one payment now — no type is negotiated at all.
    expect(createPaymentLinkForBooking.mock.calls[0][0]).not.toHaveProperty('type');
  });

  it('ignores a legacy params.type saved before the single-payment change', async () => {
    createPaymentLinkForBooking.mockResolvedValue({ ok: true, payment: { id: 'pay1' }, sentChannels: [] });

    await ACTION_MAP.send_payment_link.execute({ booking, params: { type: 'deposit' } });

    const arg = createPaymentLinkForBooking.mock.calls[0][0];
    expect(arg).not.toHaveProperty('type');
    expect(arg.amount).toBeUndefined();
  });

  // Regression: the old rule-builder rendered the amount field for every
  // type, not only 'custom' (its label only said so) — so a rule saved as
  // {type:'deposit', amount:'500'} is a real shape already in the DB, where
  // the old executor's 'deposit' branch ignored the amount outright. A rule
  // in that shape must keep ignoring it, not suddenly mint a custom charge.
  it('ignores a stray amount left over from a legacy non-custom type', async () => {
    createPaymentLinkForBooking.mockResolvedValue({ ok: true, payment: { id: 'pay1' }, sentChannels: [] });

    await ACTION_MAP.send_payment_link.execute({
      booking,
      params: { type: 'deposit', amount: '500' },
    });

    expect(createPaymentLinkForBooking.mock.calls[0][0].amount).toBeUndefined();
  });

  it('honours amount when a legacy rule explicitly chose custom', async () => {
    createPaymentLinkForBooking.mockResolvedValue({ ok: true, payment: { id: 'pay1' }, sentChannels: [] });

    await ACTION_MAP.send_payment_link.execute({
      booking,
      params: { type: 'custom', amount: '500' },
    });

    expect(createPaymentLinkForBooking).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 50000 }),
    );
  });

  it('converts a custom amount from major SAR units to halalas', async () => {
    createPaymentLinkForBooking.mockResolvedValue({ ok: true, payment: { id: 'pay1' }, sentChannels: [] });

    await ACTION_MAP.send_payment_link.execute({ booking, params: { amount: '500' } });

    expect(createPaymentLinkForBooking).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 50000 }),
    );
  });

  it('surfaces the underlying failure reason instead of failing silently', async () => {
    createPaymentLinkForBooking.mockResolvedValue({ ok: false, error: 'nothing_to_charge', status: 400 });

    const result = await ACTION_MAP.send_payment_link.execute({ booking, params: {} });

    expect(result.ok).toBe(false);
    expect(result.detail).toContain('nothing_to_charge');
  });
});
