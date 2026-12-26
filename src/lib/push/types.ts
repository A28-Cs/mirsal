// VIORA — push provider contract
//
// Mirrors src/lib/messages/types.ts: one interface, a Mock implementation for
// dev, and a real vendor (FCM) selected via env with a safe fallback to mock
// when credentials are incomplete. Swapping mock -> fcm is a config change
// (env vars) — never a code change.

/** A request to send one push notification to one device token. */
export interface SendPushInput {
  /** The device's FCM registration token. */
  token: string;
  title: string;
  body: string;
  /** Extra key/value payload the client can act on (e.g. actionUrl, type). */
  data?: Record<string, string>;
}

/** The outcome of a send attempt. */
export interface SendPushResult {
  /** Whether the provider accepted the message. */
  ok: boolean;
  /** True when the token itself is dead (unregistered/invalid) — caller should prune it. */
  tokenInvalid?: boolean;
  /** Failure reason when ok=false. */
  error?: string;
}

/**
 * A push provider. Each concrete provider declares whether it is "live"
 * (talks to a real external service) or a mock/simulator.
 */
export interface PushProvider {
  /** Vendor name, e.g. 'mock' | 'fcm'. */
  readonly name: string;
  /** false for the mock/simulated provider, true when contacting FCM. */
  readonly live: boolean;
  /** Send a single push. Must never throw — return ok=false on failure. */
  send(input: SendPushInput): Promise<SendPushResult>;
}
