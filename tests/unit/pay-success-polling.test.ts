// VIORA — GET /api/payments/[id]/public-status.
//
// The guest lands on /pay/success straight from a Tap redirect, with
// no session — this route deliberately needs none, and returns ONLY
// {status}, never amount/guest/booking details, since the id is reachable by
// anyone who has (or guesses) it from the redirect URL. Full redirect -> poll
// -> success is an E2E concern (Playwright), not covered here.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { paymentFindUnique, paymentUpdate, readStatus } = vi.hoisted(() => ({
  paymentFindUnique: vi.fn(),
  paymentUpdate: vi.fn(),
  readStatus: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: { findUnique: paymentFindUnique, update: paymentUpdate },
  },
}));

vi.mock('@/lib/payments/provider', () => ({
  resolvePaymentProvider: async () => ({ name: 'mock', live: false, readStatus }),
}));

vi.mock('@/lib/payments/settle', () => ({
  settlePaidPayment: vi.fn(async () => undefined),
}));

import { GET } from '@/app/api/payments/[id]/public-status/route';

function req(id: string) {
  return GET(new Request(`http://localhost/api/payments/${id}/public-status`), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  paymentFindUnique.mockReset();
  paymentUpdate.mockReset();
  readStatus.mockReset();
});

describe('GET /api/payments/[id]/public-status', () => {
  it('returns only {status} for a terminal payment, with no auth required', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'pay1', status: 'paid', providerId: 'chg_1', method: 'mada',
      amount: 50000, currency: 'SAR', description: 'x', bookingId: 'b1',
      createdBy: 'op1', createdName: 'اسم حساس',
    });

    const res = await req('pay1');
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({ status: 'paid' });
    // No leaked fields — amount/description/createdName etc. must not appear.
    expect(Object.keys(body.data)).toEqual(['status']);
    expect(readStatus).not.toHaveBeenCalled(); // already terminal, no re-poll
  });

  it('404s cleanly for an unknown payment id', async () => {
    paymentFindUnique.mockResolvedValue(null);
    const res = await req('nope');
    expect(res.status).toBe(404);
  });

  it('re-polls the provider and reflects a fresh transition to paid', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'pay1', status: 'initiated', providerId: 'chg_1', method: null,
    });
    readStatus.mockResolvedValue({ ok: true, status: 'paid', method: 'visa' });
    paymentUpdate.mockResolvedValue({ id: 'pay1', status: 'paid', providerId: 'chg_1' });

    const res = await req('pay1');
    const body = await res.json();

    expect(body.data).toEqual({ status: 'paid' });
    expect(paymentUpdate).toHaveBeenCalledTimes(1);
  });

  it('does not re-poll when there is no providerId yet', async () => {
    paymentFindUnique.mockResolvedValue({ id: 'pay1', status: 'initiated', providerId: null });
    const res = await req('pay1');
    const body = await res.json();
    expect(body.data).toEqual({ status: 'initiated' });
    expect(readStatus).not.toHaveBeenCalled();
  });
});
