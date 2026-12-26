// VIORA — outbound push endpoint resolution.
//
// The full delivery path (booking mutation -> pushUnitToAllChannels -> PUT the
// .ics to the OTA) is verified end to end against the real database and a live
// HTTP endpoint (see the session's e2e run). These unit tests lock the pure,
// env-driven piece that decides WHERE a push is delivered — the part most
// likely to break silently when someone renames an env var.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolvePushEndpoint } from '@/lib/channels/push';

const ENV = { ...process.env };
beforeEach(() => {
  // Clear any push endpoints so each test starts from a known state.
  for (const k of Object.keys(process.env)) {
    if (k.startsWith('CHANNEL_PUSH_ENDPOINT')) delete process.env[k];
  }
});
afterEach(() => { process.env = { ...ENV }; });

describe('resolvePushEndpoint', () => {
  it('returns undefined when nothing is configured (OTA pulls our feed)', () => {
    expect(resolvePushEndpoint('airbnb')).toBeUndefined();
  });

  it('prefers the platform-specific endpoint over the generic fallback', () => {
    process.env.CHANNEL_PUSH_ENDPOINT = 'https://generic.example/ingest';
    process.env.CHANNEL_PUSH_ENDPOINT_AIRBNB = 'https://airbnb.example/ingest';
    expect(resolvePushEndpoint('airbnb')).toBe('https://airbnb.example/ingest');
  });

  it('falls back to the generic endpoint when no platform one exists', () => {
    process.env.CHANNEL_PUSH_ENDPOINT = 'https://generic.example/ingest';
    expect(resolvePushEndpoint('agoda')).toBe('https://generic.example/ingest');
  });

  it('normalises the platform into the env-var suffix', () => {
    // booking_com -> CHANNEL_PUSH_ENDPOINT_BOOKING_COM
    process.env.CHANNEL_PUSH_ENDPOINT_BOOKING_COM = 'https://bk.example/ingest';
    expect(resolvePushEndpoint('booking_com')).toBe('https://bk.example/ingest');
  });

  it('upper-cases and collapses non-alphanumerics in the suffix', () => {
    process.env['CHANNEL_PUSH_ENDPOINT_MY_OTA'] = 'https://x.example';
    expect(resolvePushEndpoint('my-ota')).toBe('https://x.example');
    expect(resolvePushEndpoint('My.OTA')).toBe('https://x.example');
  });

  it('does not leak one platform’s endpoint to another', () => {
    process.env.CHANNEL_PUSH_ENDPOINT_AIRBNB = 'https://airbnb.example/ingest';
    expect(resolvePushEndpoint('agoda')).toBeUndefined();
  });
});
