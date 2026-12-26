// VIORA — Mock lock provider (simulator)
//
// Simulates a smart lock locally. No network calls; codes are "provisioned"
// instantly and always succeed. This is what runs in the sandbox and in dev so
// the whole feature is fully exercisable without any hardware, and it is also
// the safe fallback when a real provider is selected but not configured.

import crypto from 'crypto';
import type {
  LockProviderClient,
  ProvisionCodeResult,
  LockStatusReading,
} from '@/lib/locks/types';

/** Cryptographically-random N-digit numeric PIN. */
export function randomPin(length = 4): string {
  let pin = '';
  for (let i = 0; i < length; i++) pin += crypto.randomInt(0, 10).toString();
  return pin;
}

export class MockLockProvider implements LockProviderClient {
  readonly name = 'mock' as const;
  readonly live = false;

  generateCode(length = 4): string {
    return randomPin(length);
  }

  async provisionCode(): Promise<ProvisionCodeResult> {
    // A real vendor would return its own id; the mock fabricates one.
    return { externalCodeId: `mock-${crypto.randomBytes(4).toString('hex')}` };
  }

  async revokeCode(): Promise<void> {
    // No-op for the simulator.
  }

  async unlock(): Promise<{ ok: boolean }> {
    return { ok: true };
  }

  async readStatus(): Promise<LockStatusReading> {
    // Stable simulated reading.
    return { battery: 100, online: true };
  }
}
