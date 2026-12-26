// VIORA — inbound webhook authentication.
//
// REGRESSION: verifyAlmosaferSignature returns TRUE when no secret is
// configured, so the sandbox works offline. In a real deployment with the env
// var unset that meant an UNSIGNED POST created and cancelled real bookings —
// confirmed end to end on 2026-07-24 (HTTP 200 + a live row). The route now
// refuses to run at all when no secret exists and the database is enabled.
//
// Same failure shape as the old `if (CRON_SECRET)` guard: a convenience that
// silently disables authentication in exactly the environment that needs it.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { verifyAlmosaferSignature } from '@/lib/channels/almosafer';
import { assertWebhookConfigured, assertCronAuth } from '@/lib/channels/access';
import { createHmac } from 'node:crypto';

const SECRET = 'test-secret';
const body = '{"event":"booking.created"}';
const sign = (b: string, s = SECRET) => createHmac('sha256', s).update(b, 'utf8').digest('hex');

const ENV = { ...process.env };
beforeEach(() => { process.env = { ...ENV }; });
afterEach(() => { process.env = ENV; });

/** Simulate a real deployment (USE_DATABASE=true + DATABASE_URL set). */
function liveDeployment() {
  process.env.USE_DATABASE = 'true';
  process.env.DATABASE_URL = 'postgresql://localhost:5432/x';
}

describe('signature verification', () => {
  it('accepts a correct HMAC, with or without the sha256= prefix', () => {
    const sig = sign(body);
    expect(verifyAlmosaferSignature(body, sig, { envSecret: SECRET })).toBe(true);
    expect(verifyAlmosaferSignature(body, `sha256=${sig}`, { envSecret: SECRET })).toBe(true);
  });

  it('rejects a tampered body', () => {
    const sig = sign(body);
    expect(verifyAlmosaferSignature(body + ' ', sig, { envSecret: SECRET })).toBe(false);
  });

  it('rejects a signature made with a different secret', () => {
    expect(verifyAlmosaferSignature(body, sign(body, 'other'), { envSecret: SECRET })).toBe(false);
  });

  it('rejects a missing, empty or malformed signature', () => {
    expect(verifyAlmosaferSignature(body, null, { envSecret: SECRET })).toBe(false);
    expect(verifyAlmosaferSignature(body, '', { envSecret: SECRET })).toBe(false);
    expect(verifyAlmosaferSignature(body, 'zzzz', { envSecret: SECRET })).toBe(false);
    expect(verifyAlmosaferSignature(body, 'ab', { envSecret: SECRET })).toBe(false);
  });

  it('prefers a per-link secret over the environment secret', () => {
    expect(
      verifyAlmosaferSignature(body, sign(body, 'link'), { linkSecret: 'link', envSecret: SECRET }),
    ).toBe(true);
    // A signature valid for the env secret must NOT pass when a link secret is set.
    expect(
      verifyAlmosaferSignature(body, sign(body, SECRET), { linkSecret: 'link', envSecret: SECRET }),
    ).toBe(false);
  });

  it('still accepts everything when no secret exists — which is why the route guards first', () => {
    process.env.ALMOSAFER_WEBHOOK_SECRET = '';
    expect(verifyAlmosaferSignature(body, null, {})).toBe(true);
  });
});

describe('assertWebhookConfigured', () => {
  it('refuses to serve a live deployment with no secret', () => {
    liveDeployment();
    const r = assertWebhookConfigured(undefined);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(503);
  });

  it('allows a configured deployment', () => {
    liveDeployment();
    expect(assertWebhookConfigured(SECRET).ok).toBe(true);
  });

  it('allows demo mode, where no real data is at stake', () => {
    delete process.env.USE_DATABASE;
    expect(assertWebhookConfigured(undefined).ok).toBe(true);
  });
});

describe('assertCronAuth — the same failure shape', () => {
  it('refuses a live deployment with no CRON_SECRET', () => {
    liveDeployment();
    delete process.env.CRON_SECRET;
    const r = assertCronAuth('Bearer anything');
    expect(r.ok).toBe(false);
    expect(r.status).toBe(503);
  });

  it('rejects a wrong or missing bearer token', () => {
    liveDeployment();
    process.env.CRON_SECRET = 'abc';
    expect(assertCronAuth(null).ok).toBe(false);
    expect(assertCronAuth('Bearer wrong').ok).toBe(false);
    expect(assertCronAuth('abc').ok).toBe(false);
    expect(assertCronAuth('Bearer abc').ok).toBe(true);
  });
});
