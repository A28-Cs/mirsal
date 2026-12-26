// VIORA — messaging provider contract
//
// A single abstraction over the channels we send outbound messages on
// (email + SMS). Mirrors the smart-lock provider pattern: one interface,
// a Mock implementation for dev, and real vendors selected via env with a
// safe fallback to mock when credentials are incomplete.
//
// Swapping mock -> real (Resend for email, OurSMS for SMS) is a config change
// (env vars) — never a code change.

import type { MessageChannel } from '@/types';

/** A request to send one message on a given channel. */
export interface SendMessageInput {
  /** Recipient — an email address (channel='email') or phone number (channel='sms'). */
  to: string;
  /** Email subject. Ignored for SMS. */
  subject?: string;
  /** Plain-text body (used as-is for SMS; wrapped in an HTML template for email). */
  body: string;
  /** Optional pre-rendered HTML for email. Falls back to a default template. */
  html?: string;
}

/** The outcome of a send attempt. */
export interface SendMessageResult {
  /** Whether the provider accepted the message. */
  ok: boolean;
  /** Provider's own id for the message (e.g. OurSMS msgId), if any. */
  providerId?: string;
  /** Failure reason when ok=false. */
  error?: string;
}

/**
 * A channel provider (email or SMS). Each concrete provider declares whether
 * it is "live" (talks to a real external service) or a mock/simulator.
 */
export interface MessageChannelProvider {
  /** Channel this provider handles. */
  readonly channel: MessageChannel;
  /** Vendor name, e.g. 'mock' | 'resend' | 'oursms'. */
  readonly name: string;
  /** false for mock/simulated providers, true when contacting a real service. */
  readonly live: boolean;
  /** Send a single message. Must never throw — return ok=false on failure. */
  send(input: SendMessageInput): Promise<SendMessageResult>;
}
