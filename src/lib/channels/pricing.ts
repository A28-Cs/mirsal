// VIORA — Channel pricing resolver (the price "engine" → channel payload map).
//
// The single place that answers "what nightly rate should we publish to an
// external channel for this unit?". Today VIORA's authoritative rate is the
// unit's `pricePerNight`, but real deployments layer seasonal multipliers,
// weekend uplifts, length-of-stay discounts and per-channel commission
// gross-ups on top. Centralizing that here means:
//
//   • the Almosafer REST push, the iCal X-VIORA-RATE embed and any future
//     channel all read ONE resolver — they never re-implement pricing;
//   • the business rules can evolve without touching the transport code;
//   • it is pure/deterministic given its inputs, so it is unit-testable.
//
// The resolver returns a channel-ready rate object (amount + currency), which
// maps directly onto the Almosafer payload `rate: { amount, currency }` and
// onto the iCal rate field.

import { getUnitRate } from '@/lib/server-data';
import { isApiChannel } from '@/types';
import type { ChannelPlatform } from '@/types';

export interface ChannelRate {
  /** Nightly amount in SAR major units, rounded to the nearest riyal. */
  amount: number;
  currency: 'SAR';
}

export interface ResolveRateOptions {
  /**
   * Per-channel commission (0–1). When a channel charges the guest a
   * commission on top, we gross-up the published rate so VIORA still nets the
   * base. Optional; default 0 (publish the base rate as-is).
   */
  channelCommission?: number;
  /**
   * A seasonal / demand multiplier (e.g. 1.25 for peak). Optional; default 1.
   * This is the extension point for a future dynamic-pricing engine.
   */
  demandMultiplier?: number;
}

/**
 * Pure rate math: base → (× demand) → (÷ (1 − commission)) → round.
 * Separated from I/O so it can be tested without a DB.
 */
export function computeChannelRate(
  baseRate: number,
  opts: ResolveRateOptions = {},
): number {
  const demand = opts.demandMultiplier && opts.demandMultiplier > 0 ? opts.demandMultiplier : 1;
  const commission =
    opts.channelCommission && opts.channelCommission > 0 && opts.channelCommission < 1
      ? opts.channelCommission
      : 0;

  let rate = baseRate * demand;
  if (commission > 0) rate = rate / (1 - commission); // gross-up
  return Math.round(rate);
}

/**
 * Resolve the channel-ready nightly rate for a unit, or `undefined` when the
 * unit has no rate configured (in which case callers must NOT push a price).
 *
 * `platform` is accepted for future per-platform rules; today the mapping is
 * uniform. `opts` lets the caller inject commission / demand adjustments.
 */
export async function resolveChannelRate(
  unitId: string,
  platform?: ChannelPlatform,
  opts: ResolveRateOptions = {},
): Promise<ChannelRate | undefined> {
  const base = await getUnitRate(unitId);
  if (base == null || base <= 0) return undefined;
  // `platform`/`isApiChannel` reserved for future per-channel pricing; kept in
  // the signature so callers already pass it and no transport code changes
  // when the rules diverge.
  void (platform && isApiChannel(platform));
  return { amount: computeChannelRate(base, opts), currency: 'SAR' };
}
