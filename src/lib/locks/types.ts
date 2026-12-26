// VIORA — smart-lock provider contract
//
// The single interface every lock integration must implement. The app only
// ever talks to a `LockProviderClient` (resolved via getLockProvider), so
// swapping the mock simulator for a real vendor (TTLock/Yale/...) is a config
// change, not a code change — exactly like the OTP email provider.

import type { LockProvider as LockProviderName } from '@/types';

export interface ProvisionCodeInput {
  /** The lock's externalId at the vendor (the mock ignores this). */
  lockExternalId?: string;
  code: string;
  validFrom: Date;
  validTo: Date;
  label: string;
}

export interface ProvisionCodeResult {
  /** The vendor's own handle for the created code (used later to revoke it). */
  externalCodeId?: string;
}

export interface LockStatusReading {
  /** Battery percentage 0-100. */
  battery: number;
  online: boolean;
}

export interface LockProviderClient {
  readonly name: LockProviderName;
  /** True when this provider talks to real hardware (false = simulation). */
  readonly live: boolean;
  /** Generate a fresh numeric PIN (default 4 digits). */
  generateCode(length?: number): string;
  /** Push a time-bounded code to the device. Returns a vendor code handle. */
  provisionCode(input: ProvisionCodeInput): Promise<ProvisionCodeResult>;
  /** Remove a code from the device. */
  revokeCode(externalCodeId: string | undefined, code: string): Promise<void>;
  /** Remotely unlock (returns success). */
  unlock(lockExternalId: string | undefined): Promise<{ ok: boolean }>;
  /** Read current battery % and online status. */
  readStatus(lockExternalId: string | undefined): Promise<LockStatusReading>;
}
