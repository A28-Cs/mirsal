import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { seal, open, isEncryptionConfigured, EncryptionUnavailableError } from '@/lib/settings/secret-box';

const KEY_A = randomBytes(32).toString('base64');
const KEY_B = randomBytes(32).toString('base64'); // deliberately different from KEY_A

const snap = { ...process.env };

// Both SETTINGS_ENCRYPTION_KEY (explicit) and DATABASE_URL (the fallback key
// source — see secret-box.ts) must be under test control, or a real
// DATABASE_URL leaking in from the shell would make "no key configured"
// cases non-deterministic.
beforeEach(() => {
  delete process.env.SETTINGS_ENCRYPTION_KEY;
  delete process.env.DATABASE_URL;
});
afterEach(() => {
  Object.assign(process.env, snap);
  delete process.env.SETTINGS_ENCRYPTION_KEY;
  delete process.env.DATABASE_URL;
});

describe('isEncryptionConfigured', () => {
  it('is false when neither SETTINGS_ENCRYPTION_KEY nor DATABASE_URL is set', () => {
    expect(isEncryptionConfigured()).toBe(false);
  });

  it('is false for a malformed (wrong-length) explicit key, with no DATABASE_URL to fall back on', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = Buffer.from('too-short').toString('base64');
    expect(isEncryptionConfigured()).toBe(false);
  });

  it('is true for a well-formed 32-byte base64 explicit key', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    expect(isEncryptionConfigured()).toBe(true);
  });

  it('is true when only DATABASE_URL is set — no explicit key needed', () => {
    process.env.DATABASE_URL = 'postgresql://user:pw@host:5432/db';
    expect(isEncryptionConfigured()).toBe(true);
  });
});

describe('seal / open round trip', () => {
  it('encrypts and decrypts back to the original plaintext (explicit key)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const sealed = seal('sk_live_super_secret_tap_key');
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('sk_live_super_secret_tap_key');

    const result = open(sealed);
    expect(result.error).toBeUndefined();
    expect(result.value).toBe('sk_live_super_secret_tap_key');
  });

  it('encrypts and decrypts back to the original plaintext (key derived from DATABASE_URL, no explicit key)', () => {
    process.env.DATABASE_URL = 'postgresql://user:pw@host:5432/db';
    const sealed = seal('sk_live_super_secret_tap_key');
    expect(sealed.startsWith('v1:')).toBe(true);

    const result = open(sealed);
    expect(result.value).toBe('sk_live_super_secret_tap_key');
  });

  it('produces a different ciphertext each time (random IV)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const a = seal('same-plaintext');
    const b = seal('same-plaintext');
    expect(a).not.toBe(b);
    expect(open(a).value).toBe('same-plaintext');
    expect(open(b).value).toBe('same-plaintext');
  });

  it('throws EncryptionUnavailableError from seal() when no key is configured or derivable', () => {
    expect(() => seal('anything')).toThrow(EncryptionUnavailableError);
  });
});

describe('key derivation from DATABASE_URL', () => {
  it('is deterministic — the same DATABASE_URL always derives the same key', () => {
    process.env.DATABASE_URL = 'postgresql://user:pw@host:5432/db';
    const sealed = seal('a-secret');
    // Re-seal/open in a fresh call with the same env — no state carried
    // between seal() and open() other than what's derivable from env.
    expect(open(sealed).value).toBe('a-secret');
  });

  it('a different DATABASE_URL derives a different key (rotating the DB credential rotates the derived key)', () => {
    process.env.DATABASE_URL = 'postgresql://user:pw@host-a:5432/db';
    const sealed = seal('a-secret');

    process.env.DATABASE_URL = 'postgresql://user:pw@host-b:5432/db';
    const result = open(sealed);
    expect(result.value).toBeNull();
    expect(result.error).toBe('bad_key');
  });

  it('an explicit SETTINGS_ENCRYPTION_KEY takes priority over a DATABASE_URL-derived key', () => {
    process.env.DATABASE_URL = 'postgresql://user:pw@host:5432/db';
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const sealed = seal('a-secret');

    // Removing DATABASE_URL must not affect decryption — the explicit key
    // was the one actually used, proving it took priority at seal() time.
    delete process.env.DATABASE_URL;
    expect(open(sealed).value).toBe('a-secret');
  });
});

describe('legacy plaintext passthrough', () => {
  it('returns a value with no v1: prefix unchanged, even with no key configured', () => {
    const result = open('plain-legacy-value');
    expect(result.error).toBeUndefined();
    expect(result.value).toBe('plain-legacy-value');
  });

  it('returns legacy plaintext unchanged even when a key IS configured', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const result = open('plain-legacy-value');
    expect(result.value).toBe('plain-legacy-value');
  });
});

describe('failure modes are distinguishable — never masquerade as "unset"', () => {
  it('reports no_key when a sealed value exists but no key is configured or derivable', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const sealed = seal('secret-value');
    delete process.env.SETTINGS_ENCRYPTION_KEY;

    const result = open(sealed);
    expect(result.value).toBeNull();
    expect(result.error).toBe('no_key');
  });

  it('reports bad_key when decrypting with the wrong explicit key (key rotated/mismatched)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const sealed = seal('secret-value');

    process.env.SETTINGS_ENCRYPTION_KEY = KEY_B;
    const result = open(sealed);
    expect(result.value).toBeNull();
    expect(result.error).toBe('bad_key');
  });

  it('reports corrupt for a malformed v1: structure', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = KEY_A;
    const result = open('v1:only-one-part');
    expect(result.value).toBeNull();
    expect(result.error).toBe('corrupt');
  });
});
