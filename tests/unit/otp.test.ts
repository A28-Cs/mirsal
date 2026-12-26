import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  OTP_LENGTH,
  devCode,
  otpTtlMinutes,
  generateCode,
  hashCode,
  verifyCode,
  expiryFromNow,
} from '@/lib/auth/otp';

const snap = { ...process.env };
beforeEach(() => { Object.assign(process.env, snap); });
afterEach(() => { Object.assign(process.env, snap); });

describe('OTP helpers (auth)', () => {
  it('devCode defaults to 1234', () => {
    delete process.env.OTP_DEV_CODE;
    expect(devCode()).toBe('1234');
  });

  it('devCode honours OTP_DEV_CODE env', () => {
    process.env.OTP_DEV_CODE = '9999';
    expect(devCode()).toBe('9999');
  });

  it('generateCode returns the fixed dev code in dev mode', () => {
    delete process.env.OTP_DEV_CODE;
    expect(generateCode(true)).toBe('1234');
  });

  it('generateCode returns a random N-digit code in prod mode', () => {
    const c = generateCode(false);
    expect(c).toHaveLength(OTP_LENGTH);
    expect(c).toMatch(/^\d{4}$/);
  });

  it('hashCode + verifyCode round-trip (constant-time)', () => {
    const h = hashCode('1234');
    expect(h).toMatch(/^[a-f0-9]{64}$/); // sha256 hex
    expect(verifyCode('1234', h)).toBe(true);
    expect(verifyCode('0000', h)).toBe(false);
  });

  it('verifyCode trims whitespace on the submitted code', () => {
    const h = hashCode('1234');
    expect(verifyCode(' 1234 ', h)).toBe(true);
  });

  it('otpTtlMinutes defaults to 10 and reads env', () => {
    delete process.env.OTP_TTL_MINUTES;
    expect(otpTtlMinutes()).toBe(10);
    process.env.OTP_TTL_MINUTES = '5';
    expect(otpTtlMinutes()).toBe(5);
    process.env.OTP_TTL_MINUTES = 'garbage';
    expect(otpTtlMinutes()).toBe(10);
  });

  it('expiryFromNow is in the future', () => {
    expect(expiryFromNow().getTime()).toBeGreaterThan(Date.now());
  });
});

describe('AUTH_SECRET production guard (via hashCode -> authSecret)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses to hash with the known dev-secret fallback in production', () => {
    delete process.env.AUTH_SECRET;
    vi.stubEnv('NODE_ENV', 'production');
    // Previously this silently hashed with the literal string 'dev-secret',
    // making every OTP hash crackable offline by anyone who read the source.
    // It must now refuse outright instead of downgrading security silently.
    expect(() => hashCode('1234')).toThrow(/AUTH_SECRET/);
  });

  it('still falls back to a dev secret outside production (local/test convenience)', () => {
    delete process.env.AUTH_SECRET;
    vi.stubEnv('NODE_ENV', 'test');
    expect(() => hashCode('1234')).not.toThrow();
  });

  it('uses AUTH_SECRET when set, in any environment', () => {
    process.env.AUTH_SECRET = 'a-real-secret';
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => hashCode('1234')).not.toThrow();
  });
});
