// VIORA — payment provider contract
//
// A single abstraction over payment-link providers, mirroring the smart-lock
// and messaging provider patterns: one interface, a Mock implementation for
// dev, and the real vendor (Tap) selected via env with a SAFE FALLBACK to
// mock when credentials are incomplete. Swapping mock -> real is a config
// change (env vars) — never a code change.

import type { PaymentStatus } from '@/types';

/**
 * Who is paying. Tap REQUIRES a customer with a name and at least one of
 * email/phone, so callers should always pass it when known (guest for a
 * booking, primary contact for a subscription).
 */
export interface PaymentCustomer {
  name?: string;
  email?: string;
  /** Local or E.164 phone, e.g. '0555123456' or '+966555123456'. */
  phone?: string;
}

/** A request to create a hosted payment link / invoice. */
export interface CreatePaymentInput {
  /** Amount in the smallest currency unit (halalas for SAR). Must be >= 100. */
  amount: number;
  /** ISO-4217 currency code, e.g. 'SAR'. */
  currency: string;
  /** Human description shown on the checkout page. */
  description: string;
  /** Server endpoint the provider POSTs to when the invoice is paid (webhook). */
  callbackUrl?: string;
  /** Where the payer is redirected after a successful payment. */
  successUrl?: string;
  /** Where the payer is redirected on back/cancel. */
  backUrl?: string;
  /** ISO 8601 expiry timestamp. */
  expiresAt?: string;
  /**
   * Absolute base URL of the app (scheme + host) used by the mock provider to
   * build its self-hosted checkout link. Real providers ignore this. When
   * omitted, the mock provider falls back to APP_BASE_URL or a relative URL.
   */
  baseUrl?: string;
  /** Payer details. Required by Tap; ignored by mock. */
  customer?: PaymentCustomer;
  /** Our own reference (booking id / company id) echoed back by the provider. */
  reference?: string;
}

/** Result of creating a payment link. */
export interface CreatePaymentResult {
  ok: boolean;
  /** Provider's own id (e.g. a Tap charge/invoice id). */
  providerId?: string;
  /** Hosted checkout URL the guest opens to pay. */
  url?: string;
  /** Initial status (usually 'initiated'). */
  status?: PaymentStatus;
  error?: string;
}

/** Result of reading a payment's current status. */
export interface PaymentStatusReading {
  ok: boolean;
  status?: PaymentStatus;
  /** Payment method once paid (mada/visa/...). */
  method?: string;
  /** ISO timestamp of payment, when paid. */
  paidAt?: string;
  error?: string;
}

/** Raw material a provider needs to authenticate + read an inbound webhook. */
export interface WebhookInput {
  /** Parsed JSON body (may be null when the body was not valid JSON). */
  body: unknown;
  headers: Headers;
  url: URL;
}

/** What a provider extracted from an inbound webhook. */
export interface WebhookEvent {
  /** false only when the call failed authentication -> respond 401. */
  ok: boolean;
  /**
   * true when the payload is authentic but carries nothing to apply (unknown
   * shape, missing id, an event we don't act on) -> respond 200 and do nothing.
   */
  ignored?: boolean;
  /** Provider's own id, matched against Payment.providerId. */
  providerId?: string;
  status?: PaymentStatus;
  /** Payment method once paid (mada/visa/...). */
  method?: string;
  /** ISO timestamp of payment, when paid. */
  paidAt?: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Saved-card recurring billing (optional capability)
//
// Not every provider supports charging a stored card off-session. The methods
// below are OPTIONAL on the provider contract; callers must check for presence
// and fail with `recurring_not_supported` when the active provider lacks them.
// Card data is never handled by us — providers return opaque references only.
// ---------------------------------------------------------------------------

/** A request to save a card (verify + tokenize) WITHOUT charging it. */
export interface SaveCardInput {
  currency: string;
  /** Human description shown on the hosted verification page. */
  description: string;
  /** Cardholder — required by Tap (name + email/phone). */
  customer?: PaymentCustomer;
  /** Where the payer is redirected after completing the hosted 3DS page. */
  successUrl?: string;
  /** Server endpoint the provider POSTs the authorize result to (optional). */
  callbackUrl?: string;
  /** Absolute app base URL (mock provider builds its self-hosted page from it). */
  baseUrl?: string;
  /** Our own reference (subscription id) echoed back by the provider. */
  reference?: string;
}

/** Result of starting a card-save: a hosted 3DS URL the payer completes. */
export interface SaveCardResult {
  ok: boolean;
  /** Provider's authorize id — used to read the saved card once completed. */
  providerId?: string;
  /** Hosted verification/3DS URL the payer opens. */
  url?: string;
  error?: string;
}

/** The saved-card references read back from a completed authorize. */
export interface SavedCardRef {
  customerId?: string;
  cardId?: string;
  paymentAgreementId?: string;
  brand?: string;
  last4?: string;
}

/** Result of reading a completed authorize (to harvest the saved card). */
export interface AuthorizeReading {
  ok: boolean;
  /** true once the payer completed the hosted verification successfully. */
  captured?: boolean;
  card?: SavedCardRef;
  error?: string;
}

/** A merchant-initiated (off-session) charge against a previously saved card. */
export interface ChargeTokenInput {
  amount: number;
  currency: string;
  description: string;
  card: SavedCardRef;
  /** Our own reference (subscription id) echoed back by the provider. */
  reference?: string;
}

/** Result of an off-session recurring charge. */
export interface ChargeTokenResult {
  ok: boolean;
  providerId?: string;
  /** 'paid' on success; a failure status otherwise. */
  status?: PaymentStatus;
  method?: string;
  paidAt?: string;
  error?: string;
}

/** A payment-link provider (Tap, mock, ...). */
export interface PaymentProviderClient {
  /** Vendor name, e.g. 'mock' | 'tap'. */
  readonly name: string;
  /** false for the mock/simulated provider, true when contacting a real service. */
  readonly live: boolean;
  /** Create a hosted payment link. Must never throw — return ok=false on failure. */
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  /** Read a payment's current status by provider id. */
  readStatus(providerId: string): Promise<PaymentStatusReading>;
  /**
   * Verify + interpret an inbound webhook. Each provider owns its own auth
   * scheme (Tap: HMAC `hashstring`) and payload shape.
   * Must never throw — return ok=false to reject the call.
   */
  parseWebhook(input: WebhookInput): WebhookEvent;

  // --- Optional: saved-card recurring billing ---
  // Present only on providers that support off-session charging (Tap, mock).
  // Callers MUST feature-detect and fail with `recurring_not_supported` when
  // absent. All must never throw — return ok=false on failure.

  /** Start a card-save: hosted 3DS verification with NO capture. */
  saveCard?(input: SaveCardInput): Promise<SaveCardResult>;
  /** Read a completed authorize to harvest the saved-card references. */
  readAuthorize?(providerId: string): Promise<AuthorizeReading>;
  /** Void an authorize so nothing is captured (net-zero card save). */
  voidAuthorize?(providerId: string): Promise<{ ok: boolean; error?: string }>;
  /** Charge a previously saved card off-session (recurring renewal). */
  chargeToken?(input: ChargeTokenInput): Promise<ChargeTokenResult>;

  // --- Optional: cancelling an unpaid payment link ---
  // Called when a booking is cancelled while its payment link is still
  // `initiated` (unpaid), so the guest can no longer pay it. Best-effort:
  // the caller has already voided the row in VIORA's own DB regardless of
  // this result — a provider without cancel support, or a link shape that
  // doesn't support it, simply means the hosted link stays technically
  // reachable while VIORA itself no longer honors it. Must never throw.
  voidPayment?(providerId: string): Promise<{ ok: boolean; error?: string }>;
}
