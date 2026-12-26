// VIORA — POST /api/payments: the backward-compat `type`/`amount` interaction.
//
// The route accepts a legacy `type` field and ignores it — but a pre-migration
// mobile build kept its "مبلغ مخصص" text controller alive across pill
// switches, so a request like {type:'deposit', amount:30000} can arrive with
// 30000 being leftover state from an abandoned custom entry, never an
// intended charge. The old server ignored `amount` in that exact shape (only
// the 'custom' branch ever read it), so the route has to keep ignoring it —
// otherwise a stale client silently mints a custom charge instead of the
// deposit/full/remaining link the operator actually asked for.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createPaymentLinkForBooking, getRequestScope } = vi.hoisted(() => ({
  createPaymentLinkForBooking: vi.fn(),
  getRequestScope: vi.fn(),
}));

vi.mock('@/lib/payments/create', () => ({ createPaymentLinkForBooking }));
vi.mock('@/lib/auth/scope', () => ({
  getRequestScope,
  getBlockContext: vi.fn(),
  isBlockedPair: vi.fn(),
  MATCH_NONE: { id: '__none__' },
}));
vi.mock('@/lib/prisma', () => ({ prisma: { booking: { findUnique: vi.fn() } } }));

import { POST } from '@/app/api/payments/route';

function post(body: Record<string, unknown>) {
  return POST(new Request('http://localhost/api/payments', { method: 'POST', body: JSON.stringify(body) }));
}

describe('POST /api/payments — legacy type/amount compat shim', () => {
  beforeEach(() => {
    createPaymentLinkForBooking.mockReset().mockResolvedValue({
      ok: true,
      payment: { id: 'pay1' },
      sentChannels: [],
    });
    // No session -> tenant/block guard is skipped (unrelated to this shim);
    // mirrors an internal/automation-style caller.
    getRequestScope.mockReset().mockResolvedValue(null);
  });

  it('drops a stray amount when a legacy non-custom type is sent alongside it', async () => {
    await post({ bookingId: 'b1', type: 'deposit', amount: 30000 });
    expect(createPaymentLinkForBooking.mock.calls[0][0].amount).toBeUndefined();
  });

  it('honours amount when the legacy type is explicitly custom', async () => {
    await post({ bookingId: 'b1', type: 'custom', amount: 30000 });
    expect(createPaymentLinkForBooking.mock.calls[0][0].amount).toBe(30000);
  });

  it('honours amount when no type is sent at all (a post-migration client)', async () => {
    await post({ bookingId: 'b1', amount: 30000 });
    expect(createPaymentLinkForBooking.mock.calls[0][0].amount).toBe(30000);
  });

  it('still creates a default full-balance link when neither is sent', async () => {
    await post({ bookingId: 'b1', type: 'full' });
    expect(createPaymentLinkForBooking.mock.calls[0][0].amount).toBeUndefined();
  });
});
