// VIORA — Channel Manager provider contract.
//
// Distributes a unit's listing (content + price + availability) to OTAs
// (Booking.com / Expedia / Airbnb / Agoda...) through a single intermediary
// aggregator, rather than integrating each OTA directly. Mirrors the messaging
// & smart-lock provider pattern: one interface, a Mock for dev, and a real
// aggregator (e.g. Channex) selected via env — switching is a config change,
// never a code change.

import type { ChannelPlatform } from '@/types';

/** A listing's content snapshot pushed to a channel. */
export interface ListingContent {
  unitId: string;
  /** Public title, e.g. "برج العليا - شقة A-101". */
  title: string;
  description: string;
  city: string;
  address: string;
  bedrooms: number;
  bathrooms: number;
  /** Nightly rate in SAR (major units). */
  ratePerNight: number;
  /** Public image URLs. */
  images: string[];
  /** iCal feed VIORA exposes for this unit (availability source of truth). */
  icalUrl?: string;
}

/** Request to publish/update one listing on one platform. */
export interface PublishInput {
  platform: ChannelPlatform;
  content: ListingContent;
  /** Existing aggregator id when updating rather than creating. */
  externalId?: string;
}

/** Outcome of a publish/update attempt. */
export interface PublishResult {
  ok: boolean;
  /** Aggregator's id for the listing (store it for future updates). */
  externalId?: string;
  /** Aggregator's hosted listing URL, if any. */
  externalUrl?: string;
  /** Whether the OTA accepted it immediately (published) or it's pending. */
  pending?: boolean;
  error?: string;
}

/** A single connected channel as reported by the aggregator. */
export interface ChannelStatus {
  platform: ChannelPlatform;
  connected: boolean;
}

/**
 * A Channel Manager aggregator. Each provider declares whether it is "live"
 * (talks to a real aggregator) or a mock/simulator.
 */
export interface ChannelManagerProvider {
  /** Aggregator name, e.g. 'mock' | 'channex' | 'nextpax'. */
  readonly name: string;
  /** True for real aggregators; false for the mock/simulator. */
  readonly live: boolean;
  /** Which OTAs this aggregator can currently distribute to. */
  channels(): Promise<ChannelStatus[]>;
  /** Create or update a listing on one platform. */
  publish(input: PublishInput): Promise<PublishResult>;
  /** Push the nightly rate for an existing listing. */
  pushRate(externalId: string, ratePerNight: number): Promise<PublishResult>;
  /** Remove/unpublish a listing from a platform. */
  unpublish(externalId: string): Promise<PublishResult>;
}
