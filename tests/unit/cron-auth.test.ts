// VIORA — cron endpoints fail closed in production when CRON_SECRET is unset.
//
// Both money-touching cron routes are registered `machine: 'cron'`, which
// means src/proxy.ts performs NO authentication of its own — the handler is
// the only gate. Their check used to be wrapped in `if (secret)`, so a
// deployment that simply forgot the env var left them wide open: anyone could
// drive the automation engine (including an enabled send_payment_link rule)
// or the subscription suspension sweep.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { isProductionRuntime, runAutomation } = vi.hoisted(() => ({
  isProductionRuntime: vi.fn(() => false),
  runAutomation: vi.fn(async () => 0),
}));

vi.mock('@/lib/settings/app-settings', () => ({
  isProductionRuntime: () => isProductionRuntime(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    automationRule: { findMany: vi.fn(async () => []) },
    automationLog: { findFirst: vi.fn(async () => null) },
    booking: { findMany: vi.fn(async () => []) },
    subscription: { findMany: vi.fn(async () => []) },
    company: { findMany: vi.fn(async () => []), update: vi.fn(async () => ({})) },
  },
}));

vi.mock('@/lib/automation/engine', () => ({
  runAutomation: (...a: unknown[]) => runAutomation(...(a as [])),
}));

vi.mock('@/lib/data/mappers', () => ({ mapBooking: (b: unknown) => b }));

vi.mock('@/lib/notifications/create', () => ({
  createNotification: vi.fn(async () => ({ id: 'n1' })),
  safeNotify: async (fn: () => Promise<unknown>) => fn().catch(() => null),
  personalOrPlatform: () => ({ audience: 'platform' as const }),
}));

import { GET as automationsCron } from '@/app/api/automations/cron/route';
import { GET as subscriptionsCron } from '@/app/api/subscriptions/cron/charge/route';

const call = (
  handler: (req: Request) => Promise<Response>,
  path: string,
  query = '',
  headers: Record<string, string> = {},
) => handler(new Request(`http://localhost${path}${query}`, { headers }));

const original = process.env.CRON_SECRET;
beforeEach(() => {
  isProductionRuntime.mockReturnValue(false);
});
afterEach(() => {
  if (original === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = original;
});

describe('GET /api/automations/cron', () => {
  it('refuses in production when CRON_SECRET is not configured', async () => {
    delete process.env.CRON_SECRET;
    isProductionRuntime.mockReturnValue(true);
    const res = await call(automationsCron, '/api/automations/cron');
    const body = await res.json();
    expect(res.status).toBe(503);
    expect(body.error).toBe('cron_secret_not_configured');
    expect(runAutomation).not.toHaveBeenCalled();
  });

  it('still runs unauthenticated in local dev, so nothing changes for developers', async () => {
    delete process.env.CRON_SECRET;
    const res = await call(automationsCron, '/api/automations/cron');
    expect(res.status).toBe(200);
  });

  it('rejects a wrong secret when one IS configured', async () => {
    process.env.CRON_SECRET = 'right';
    const res = await call(automationsCron, '/api/automations/cron', '?secret=wrong');
    expect(res.status).toBe(401);
  });

  it('accepts the secret as a query param or a Bearer header (Vercel Cron)', async () => {
    process.env.CRON_SECRET = 'right';
    expect((await call(automationsCron, '/api/automations/cron', '?secret=right')).status).toBe(200);
    expect(
      (await call(automationsCron, '/api/automations/cron', '', { authorization: 'Bearer right' })).status,
    ).toBe(200);
  });
});

describe('GET /api/subscriptions/cron/charge', () => {
  it('refuses in production when CRON_SECRET is not configured', async () => {
    delete process.env.CRON_SECRET;
    isProductionRuntime.mockReturnValue(true);
    const res = await call(subscriptionsCron, '/api/subscriptions/cron/charge');
    const body = await res.json();
    expect(res.status).toBe(503);
    expect(body.error).toBe('cron_secret_not_configured');
  });

  it('rejects a wrong secret when one IS configured', async () => {
    process.env.CRON_SECRET = 'right';
    const res = await call(subscriptionsCron, '/api/subscriptions/cron/charge', '?secret=wrong');
    expect(res.status).toBe(401);
  });

  it('runs with the right secret', async () => {
    process.env.CRON_SECRET = 'right';
    const res = await call(subscriptionsCron, '/api/subscriptions/cron/charge', '?secret=right');
    expect(res.status).toBe(200);
  });
});
