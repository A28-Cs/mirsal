// VIORA — Tap Payments provider (real)
//
// Creates hosted payment links via Tap and reads their status. Selected when
// PAYMENT_PROVIDER=tap and TAP_SECRET_KEY is set; otherwise the registry falls
// back to the mock provider.
//
// API reference: https://developers.tap.company/reference
//   Base URL : https://api.tap.company/v2
//   Auth     : Bearer <secret key>   (sk_test_... / sk_live_...)
//
// Two link flavours, chosen with TAP_MODE:
//
//   charge  (default) — POST /charges with source.id = src_all. Returns a
//                       hosted checkout page (transaction.url) offering every
//                       method enabled on the account (mada, visa, mastercard,
//                       Apple Pay, ...). Universally available on Tap accounts.
//   invoice           — POST /invoices. A shareable invoice link that supports
//                       an expiry date. Requires Invoices to be enabled on the
//                       merchant account.
//
// Amount units: our whole codebase stores minor units (halalas). Tap expects
// MAJOR units with the currency's own decimal precision (SAR 2, KWD 3, JPY 0),
// so every amount is converted on the way out.

import { createHmac, timingSafeEqual } from 'crypto';
import type {
  PaymentProviderClient,
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentStatusReading,
  WebhookInput,
  WebhookEvent,
  SaveCardInput,
  SaveCardResult,
  AuthorizeReading,
  ChargeTokenInput,
  ChargeTokenResult,
  SavedCardRef,
} from '../types';
import type { PaymentStatus } from '@/types';
import { splitPhoneValue } from '@/lib/phone';

const DEFAULT_BASE = 'https://api.tap.company/v2';

export type TapMode = 'charge' | 'invoice';

export interface TapConfig {
  secretKey: string;
  baseUrl: string;
  mode: TapMode;
  /** Merchant id from the Tap dashboard. Optional — omitted when blank. */
  merchantId?: string;
  /** Reject webhooks whose `hashstring` header doesn't match. Default: true. */
  verifyWebhook: boolean;
}

/** Read Tap config; returns null when not configured (enables the fallback). */
export function readTapConfig(): TapConfig | null {
  const secretKey = (process.env.TAP_SECRET_KEY || '').trim();
  if (!secretKey) return null;
  const mode: TapMode =
    (process.env.TAP_MODE || '').toLowerCase() === 'invoice' ? 'invoice' : 'charge';
  return {
    secretKey,
    baseUrl: (process.env.TAP_API_BASE || DEFAULT_BASE).replace(/\/+$/, ''),
    mode,
    merchantId: (process.env.TAP_MERCHANT_ID || '').trim() || undefined,
    // Opt-out only: TAP_WEBHOOK_VERIFY=off disables signature checking (debug).
    verifyWebhook: (process.env.TAP_WEBHOOK_VERIFY || '').toLowerCase() !== 'off',
  };
}

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------

/** Currencies Tap settles in that do NOT use 2 decimal places. */
const CURRENCY_DECIMALS: Record<string, number> = {
  KWD: 3,
  BHD: 3,
  OMR: 3,
  JOD: 3,
  TND: 3,
  JPY: 0,
};

export function currencyDecimals(currency: string): number {
  return CURRENCY_DECIMALS[currency.toUpperCase()] ?? 2;
}

/**
 * Minor units (what we store) -> the decimal string Tap expects.
 * 15000 SAR-halalas -> '150.00';  15000 KWD-fils -> '15.000'.
 */
export function toTapAmount(minor: number, currency: string): number {
  const d = currencyDecimals(currency);
  return Number((minor / 10 ** d).toFixed(d));
}

/** Tap's decimal amount -> our minor units. */
export function fromTapAmount(major: number, currency: string): number {
  return Math.round(major * 10 ** currencyDecimals(currency));
}

/** Minor units for 1.00 of a currency (100 halalas SAR, 1000 fils KWD, 1 JPY). */
export function oneMajorUnit(currency: string): number {
  return 10 ** currencyDecimals(currency);
}

/** Pull the saved-card references out of a completed authorize response. */
export function extractSavedCard(auth: {
  customer?: { id?: string };
  card?: { id?: string; brand?: string; scheme?: string; last_four?: string; last4?: string };
  source?: { id?: string };
  payment_agreement?: { id?: string; contract?: { id?: string } };
} | null): SavedCardRef {
  return {
    customerId: auth?.customer?.id,
    // Tap returns the reusable card reference as source.id (card_...) on a saved
    // authorize; fall back to card.id.
    cardId: auth?.card?.id || auth?.source?.id,
    paymentAgreementId: auth?.payment_agreement?.id || auth?.payment_agreement?.contract?.id,
    brand: auth?.card?.brand || auth?.card?.scheme,
    last4: auth?.card?.last_four || auth?.card?.last4,
  };
}

/** Format an amount exactly as Tap does when building the webhook hash. */
function hashAmount(amount: number, currency: string): string {
  return amount.toFixed(currencyDecimals(currency));
}

// ---------------------------------------------------------------------------
// Status mapping
// ---------------------------------------------------------------------------

/** Map a Tap CHARGE status to our PaymentStatus (safe default: initiated). */
export function mapChargeStatus(raw: string | undefined): PaymentStatus {
  switch ((raw || '').toUpperCase()) {
    case 'CAPTURED':
      return 'paid';
    case 'FAILED':
    case 'DECLINED':
    case 'RESTRICTED':
    case 'TIMEDOUT':
      return 'failed';
    case 'CANCELLED':
    case 'ABANDONED':
      return 'canceled';
    case 'VOID':
    case 'VOIDED':
      return 'voided';
    case 'REFUNDED':
      return 'refunded';
    case 'EXPIRED':
      return 'expired';
    // INITIATED / IN_PROGRESS / AUTHORIZED / UNKNOWN — still open.
    default:
      return 'initiated';
  }
}

/** Map a Tap INVOICE status to our PaymentStatus. */
export function mapInvoiceStatus(raw: string | undefined): PaymentStatus {
  switch ((raw || '').toUpperCase()) {
    case 'PAID':
      return 'paid';
    case 'CANCELLED':
      return 'canceled';
    case 'EXPIRED':
      return 'expired';
    case 'REFUNDED':
      return 'refunded';
    case 'FAILED':
      return 'failed';
    // CREATED / DRAFT / SAVED / UNPAID / OVERDUE — still open.
    default:
      return 'initiated';
  }
}

/** Pick the right mapper from the provider id Tap issued (chg_… vs inv_…). */
function mapStatusForId(id: string | undefined, raw: string | undefined): PaymentStatus {
  return id?.startsWith('inv_') ? mapInvoiceStatus(raw) : mapChargeStatus(raw);
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

/**
 * Split a phone into Tap's { country_code, number } shape. Saudi numbers are
 * assumed when no country code is present ('05...' -> 966 / '5...'); see
 * lib/phone for the country table and the parsing rules.
 */
export function splitPhone(
  raw: string | undefined,
): { country_code: string; number: string } | undefined {
  const { dial, national } = splitPhoneValue(raw || '');
  if (!national) return undefined;
  return { country_code: dial, number: national };
}

interface TapCustomerPayload {
  first_name: string;
  last_name?: string;
  email?: string;
  phone?: { country_code: string; number: string };
}

/**
 * Deliberately NO `order` field on CHARGES.
 *
 * Tap's charge `order.id` is a reference to an Order that already exists in
 * TAP's system (created through their Orders API) — not a slot for a
 * merchant's own identifier. This file used to send
 * `order: { id: <our booking id> }`, and Tap rejected every single charge
 * with `400 1204 Order id is invalid`, which silently broke BOTH the manual
 * "إنشاء رابط دفع" button and the `send_payment_link` automation action. (An
 * even earlier version sent a fabricated cart shape under `order` and got
 * `400 3115` — same root cause, different message.)
 *
 * Our booking id travels in `reference.order` + `metadata.viora_ref`, which is
 * where a merchant reference belongs and which Tap accepts, so nothing is lost
 * by omitting `order` from charges.
 *
 * INVOICES are the opposite: their `order` (amount/currency/items) is a
 * required cart, not an Orders-API reference — omitting it is what produced
 * `3108: Order is empty` in invoice mode. See createInvoice.
 */

function buildCustomer(input: CreatePaymentInput): TapCustomerPayload {
  const full = (input.customer?.name || '').trim();
  const parts = full.split(/\s+/).filter(Boolean);
  const phone = splitPhone(input.customer?.phone);
  const email = (input.customer?.email || '').trim() || undefined;
  return {
    // Tap rejects an empty first_name; fall back to a neutral label.
    first_name: parts[0] || 'Guest',
    last_name: parts.length > 1 ? parts.slice(1).join(' ') : undefined,
    email,
    phone,
  };
}

// ---------------------------------------------------------------------------
// Response shapes (only the fields we read)
// ---------------------------------------------------------------------------

interface TapSource {
  payment_method?: string;
  type?: string;
  id?: string;
}

interface TapCharge {
  id?: string;
  status?: string;
  amount?: number;
  currency?: string;
  transaction?: { url?: string; created?: string | number };
  source?: TapSource;
  card?: { brand?: string; scheme?: string };
  reference?: { gateway?: string; payment?: string; transaction?: string; order?: string };
  response?: { code?: string; message?: string };
  errors?: Array<{ code?: string; description?: string }>;
}

interface TapInvoice {
  id?: string;
  status?: string;
  url?: string;
  amount?: number;
  currency?: string;
  created?: string | number;
  transactions?: TapCharge[];
  charge?: TapCharge;
  errors?: Array<{ code?: string; description?: string }>;
}

interface TapCustomerRef {
  id?: string;
  first_name?: string;
  email?: string;
}

interface TapCardRef {
  id?: string;
  brand?: string;
  scheme?: string;
  last_four?: string;
  last4?: string;
}

interface TapAuthorize {
  id?: string;
  status?: string;
  amount?: number;
  currency?: string;
  customer?: TapCustomerRef;
  card?: TapCardRef;
  source?: TapSource & { id?: string };
  transaction?: { url?: string; created?: string | number };
  payment_agreement?: { id?: string; contract?: { id?: string } };
  errors?: Array<{ code?: string; description?: string }>;
}

interface TapToken {
  id?: string;
  card?: TapCardRef;
  errors?: Array<{ code?: string; description?: string }>;
}

/** Human-readable error out of a Tap error envelope. */
function tapError(payload: { errors?: Array<{ code?: string; description?: string }> } | null): string | null {
  const first = payload?.errors?.[0];
  if (!first) return null;
  return `${first.code ?? 'error'}: ${first.description ?? ''}`.trim();
}

/** The card brand / wallet used, for display on the payment row. */
function readMethod(charge: TapCharge | undefined): string | undefined {
  if (!charge) return undefined;
  return (
    charge.card?.brand ||
    charge.source?.payment_method ||
    charge.source?.type ||
    undefined
  );
}

/** Tap timestamps are epoch milliseconds (as a string or number). */
function toIso(value: string | number | undefined): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const ms = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(ms)) {
    const parsed = Date.parse(String(value));
    return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
  }
  return new Date(ms).toISOString();
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export class TapProvider implements PaymentProviderClient {
  readonly name = 'tap';
  readonly live = true;

  constructor(private readonly cfg: TapConfig) {}

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.cfg.secretKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    return this.cfg.mode === 'invoice'
      ? this.createInvoice(input)
      : this.createCharge(input);
  }

  /** POST /charges — hosted checkout page with every enabled method. */
  private async createCharge(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    try {
      const body = {
        amount: toTapAmount(input.amount, input.currency),
        currency: input.currency.toUpperCase(),
        description: input.description,
        // Ask Tap to render its own hosted page with all available methods.
        source: { id: 'src_all' },
        threeDSecure: true,
        save_card: false,
        customer_initiated: true,
        customer: buildCustomer(input),
        // We send our own SMS/email, so Tap's receipts stay off.
        receipt: { email: false, sms: false },
        reference: input.reference ? { order: input.reference } : undefined,
        metadata: input.reference ? { viora_ref: input.reference } : undefined,
        merchant: this.cfg.merchantId ? { id: this.cfg.merchantId } : undefined,
        post: input.callbackUrl ? { url: input.callbackUrl } : undefined,
        redirect: { url: input.successUrl || input.backUrl || input.baseUrl || '' },
      };

      const res = await fetch(`${this.cfg.baseUrl}/charges`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      });

      const charge = (await res.json().catch(() => null)) as TapCharge | null;

      if (!res.ok) {
        const detail = tapError(charge) || `http_${res.status}`;
        return { ok: false, error: `tap_${res.status}: ${detail.slice(0, 200)}` };
      }
      if (!charge?.id || !charge.transaction?.url) {
        return { ok: false, error: tapError(charge) || 'tap_invalid_response' };
      }
      return {
        ok: true,
        providerId: charge.id,
        url: charge.transaction.url,
        status: mapChargeStatus(charge.status),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  /**
   * POST /invoices — shareable invoice link (supports an expiry).
   *
   * Unlike charges, Tap's invoice endpoint REQUIRES three things (each
   * confirmed against the live API on 2026-08-19 by walking its validation
   * errors): a `due` date (`3118: Due date is invalid` without one), an
   * `order` object (`3108: Order is empty` — the error the dashboard showed
   * when this method omitted it), and at least one `order.items` entry
   * (`3108: Order - Items is empty`). `payment_methods: ['src_all']` is a
   * CHARGE source id, not an invoice payment-method code, and gets the
   * misleading `3115: Invalid payment method` — omitting the field enables
   * all methods. With all of that right, our account still answers
   * `3119: Your account is pending approval` — invoicing is a separately
   * approved Tap product, so this mode stays unusable until Tap enables it
   * for the merchant account. Prefer `charge` mode until then.
   */
  private async createInvoice(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    try {
      const customer = buildCustomer(input);
      const amount = toTapAmount(input.amount, input.currency);
      const currency = input.currency.toUpperCase();
      // `due` is mandatory; an open-ended payment link still needs one, so
      // default to 30 days out when the caller didn't ask for an expiry.
      const dueMs = input.expiresAt ? Date.parse(input.expiresAt) : Date.now() + 30 * 86_400_000;
      const body = {
        amount,
        currency,
        description: input.description,
        customer,
        // Tap would otherwise SMS/email the invoice itself; we do that.
        notifications: { channels: [] as string[] },
        due: dueMs,
        expiry: dueMs,
        order: {
          amount,
          currency,
          items: [
            {
              amount,
              currency,
              name: input.description?.slice(0, 200) || 'Booking payment',
              quantity: 1,
            },
          ],
        },
        reference: input.reference ? { order: input.reference } : undefined,
        metadata: input.reference ? { viora_ref: input.reference } : undefined,
        merchant: this.cfg.merchantId ? { id: this.cfg.merchantId } : undefined,
        post: input.callbackUrl ? { url: input.callbackUrl } : undefined,
        redirect: { url: input.successUrl || input.backUrl || input.baseUrl || '' },
      };

      const res = await fetch(`${this.cfg.baseUrl}/invoices`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      });

      const inv = (await res.json().catch(() => null)) as TapInvoice | null;

      if (!res.ok) {
        const detail = tapError(inv) || `http_${res.status}`;
        return { ok: false, error: `tap_${res.status}: ${detail.slice(0, 200)}` };
      }
      if (!inv?.id || !inv.url) {
        return { ok: false, error: tapError(inv) || 'tap_invalid_response' };
      }
      return {
        ok: true,
        providerId: inv.id,
        url: inv.url,
        status: mapInvoiceStatus(inv.status),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  async readStatus(providerId: string): Promise<PaymentStatusReading> {
    const isInvoice = providerId.startsWith('inv_');
    const path = isInvoice ? 'invoices' : 'charges';
    try {
      const res = await fetch(`${this.cfg.baseUrl}/${path}/${providerId}`, {
        headers: this.headers(),
      });
      const payload = (await res.json().catch(() => null)) as
        | (TapCharge & TapInvoice)
        | null;

      if (!res.ok) {
        const detail = tapError(payload) || `http_${res.status}`;
        return { ok: false, error: `tap_${res.status}: ${detail.slice(0, 200)}` };
      }

      const status = isInvoice
        ? mapInvoiceStatus(payload?.status)
        : mapChargeStatus(payload?.status);

      // An invoice carries its paid charge in `transactions[]` / `charge`.
      const charge: TapCharge | undefined = isInvoice
        ? payload?.charge ??
          payload?.transactions?.find((t) => mapChargeStatus(t.status) === 'paid') ??
          payload?.transactions?.[0]
        : (payload as TapCharge | null) ?? undefined;

      return {
        ok: true,
        status,
        method: readMethod(charge),
        paidAt:
          status === 'paid'
            ? toIso(charge?.transaction?.created ?? payload?.created)
            : undefined,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  // -------------------------------------------------------------------------
  // Saved-card recurring billing
  // -------------------------------------------------------------------------

  /**
   * Save a card WITHOUT charging it: create an authorize with `save_card: true`
   * and `threeDSecure: true`, which returns a hosted 3DS page like a charge.
   *
   * We hold the smallest sensible amount (1.00 in the plan currency) and set
   * Tap's `auto: { type: 'VOID' }` so the hold is released automatically even if
   * our explicit void call is missed — the net charge to the card is zero. Once
   * the payer completes the page, `readAuthorize` harvests the customer/card/
   * payment-agreement ids Tap saved.
   */
  async saveCard(input: SaveCardInput): Promise<SaveCardResult> {
    try {
      const currency = input.currency.toUpperCase();
      const body = {
        // Minimum verifiable hold — voided immediately after.
        amount: toTapAmount(oneMajorUnit(currency), currency),
        currency,
        threeDSecure: true,
        save_card: true,
        customer_initiated: true,
        description: input.description,
        customer: buildCustomer({
          amount: 0,
          currency,
          description: input.description,
          customer: input.customer,
        } as CreatePaymentInput),
        // Release the hold automatically after 60 minutes as a safety net.
        auto: { type: 'VOID', time: 60 },
        receipt: { email: false, sms: false },
        reference: input.reference ? { order: input.reference } : undefined,
        metadata: input.reference ? { viora_ref: input.reference } : undefined,
        merchant: this.cfg.merchantId ? { id: this.cfg.merchantId } : undefined,
        post: input.callbackUrl ? { url: input.callbackUrl } : undefined,
        redirect: { url: input.successUrl || input.baseUrl || '' },
      };

      const res = await fetch(`${this.cfg.baseUrl}/authorize`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      });
      const auth = (await res.json().catch(() => null)) as TapAuthorize | null;

      if (!res.ok) {
        const detail = tapError(auth) || `http_${res.status}`;
        return { ok: false, error: `tap_${res.status}: ${detail.slice(0, 200)}` };
      }
      if (!auth?.id || !auth.transaction?.url) {
        return { ok: false, error: tapError(auth) || 'tap_invalid_response' };
      }
      return { ok: true, providerId: auth.id, url: auth.transaction.url };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  /** Read a completed authorize and harvest the saved-card references. */
  async readAuthorize(providerId: string): Promise<AuthorizeReading> {
    try {
      const res = await fetch(`${this.cfg.baseUrl}/authorize/${providerId}`, {
        headers: this.headers(),
      });
      const auth = (await res.json().catch(() => null)) as TapAuthorize | null;
      if (!res.ok) {
        const detail = tapError(auth) || `http_${res.status}`;
        return { ok: false, error: `tap_${res.status}: ${detail.slice(0, 200)}` };
      }
      const status = (auth?.status || '').toUpperCase();
      // AUTHORIZED/CAPTURED both mean the payer completed 3DS and the card was
      // saved; anything else (INITIATED/FAILED/DECLINED) is not usable.
      const captured = status === 'AUTHORIZED' || status === 'CAPTURED';
      if (!captured) {
        return { ok: true, captured: false, error: `authorize_status_${status || 'unknown'}` };
      }
      const card = extractSavedCard(auth);
      if (!card.customerId || !card.cardId) {
        return { ok: true, captured: false, error: 'missing_saved_card_refs' };
      }
      return { ok: true, captured: true, card };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  /** Void an authorize so nothing is captured (belt-and-braces with auto-void). */
  async voidAuthorize(providerId: string): Promise<{ ok: boolean; error?: string }> {
    try {
      // Tap's void endpoint. auto:{type:VOID} above is the guaranteed fallback,
      // so a non-2xx here is logged but not fatal to the card-save flow.
      const res = await fetch(`${this.cfg.baseUrl}/authorize/${providerId}/void`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as TapAuthorize | null;
        return { ok: false, error: tapError(payload) || `http_${res.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  /**
   * Best-effort: cancel an unpaid Tap payment link so the guest can no longer
   * pay it. Invoice mode only — `/invoices/{id}` accepts a status update to
   * CANCELLED. Tap's `/charges` resource (the default TAP_MODE) has no
   * documented cancel endpoint for an uncaptured hosted checkout, so a
   * charge-mode link (`chg_...`) is only voided in VIORA's own DB by the
   * caller; this returns a explicit unsupported error rather than silently
   * pretending to succeed.
   *
   * NOTE: the exact Tap invoice-cancel payload below should be verified
   * against current Tap docs/sandbox before relying on it in production —
   * not independently confirmed against a live Tap account in this change.
   */
  async voidPayment(providerId: string): Promise<{ ok: boolean; error?: string }> {
    if (!providerId.startsWith('inv_')) {
      return { ok: false, error: 'tap_charge_cancel_unsupported' };
    }
    try {
      const res = await fetch(`${this.cfg.baseUrl}/invoices/${providerId}`, {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify({ status: 'CANCELLED' }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as TapInvoice | null;
        return { ok: false, error: tapError(payload) || `tap_${res.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  /**
   * Charge a saved card off-session (recurring renewal). Two steps:
   *   1) POST /tokens { saved_card: { card_id, customer_id } } -> tok_...
   *   2) POST /charges with source.id = tok, customer.id, customer_initiated:false
   *      and payment_agreement.id (the stored authorization). Merchant-initiated
   *      charges backed by a payment agreement skip a fresh 3DS challenge.
   */
  async chargeToken(input: ChargeTokenInput): Promise<ChargeTokenResult> {
    const { customerId, cardId, paymentAgreementId } = input.card;
    if (!customerId || !cardId) {
      return { ok: false, status: 'failed', error: 'missing_saved_card_refs' };
    }
    try {
      // 1) Tokenize the saved card (single-use token).
      const tokRes = await fetch(`${this.cfg.baseUrl}/tokens`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ saved_card: { card_id: cardId, customer_id: customerId } }),
      });
      const tok = (await tokRes.json().catch(() => null)) as TapToken | null;
      if (!tokRes.ok || !tok?.id) {
        const detail = tapError(tok) || `http_${tokRes.status}`;
        return { ok: false, status: 'failed', error: `tap_token_${tokRes.status}: ${detail.slice(0, 160)}` };
      }

      // 2) Charge the token, merchant-initiated.
      const currency = input.currency.toUpperCase();
      const body = {
        amount: toTapAmount(input.amount, currency),
        currency,
        description: input.description,
        customer_initiated: false,
        threeDSecure: false,
        customer: { id: customerId },
        source: { id: tok.id },
        payment_agreement: paymentAgreementId ? { id: paymentAgreementId } : undefined,
        receipt: { email: false, sms: false },
        reference: input.reference ? { order: input.reference } : undefined,
        metadata: input.reference ? { viora_ref: input.reference } : undefined,
        merchant: this.cfg.merchantId ? { id: this.cfg.merchantId } : undefined,
      };
      const res = await fetch(`${this.cfg.baseUrl}/charges`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      });
      const charge = (await res.json().catch(() => null)) as TapCharge | null;
      if (!res.ok) {
        const detail = tapError(charge) || `http_${res.status}`;
        return { ok: false, status: 'failed', error: `tap_${res.status}: ${detail.slice(0, 160)}` };
      }
      const status = mapChargeStatus(charge?.status);
      if (status !== 'paid') {
        return { ok: false, status, error: tapError(charge) || `charge_status_${charge?.status ?? 'unknown'}` };
      }
      return {
        ok: true,
        providerId: charge?.id,
        status: 'paid',
        method: readMethod(charge ?? undefined),
        paidAt: toIso(charge?.transaction?.created) ?? new Date().toISOString(),
      };
    } catch (err) {
      return { ok: false, status: 'failed', error: err instanceof Error ? err.message : 'tap_error' };
    }
  }

  // -------------------------------------------------------------------------
  // Webhook
  // -------------------------------------------------------------------------

  /**
   * Tap POSTs the charge/invoice object to `post.url` and signs it with a
   * `hashstring` header: HMAC-SHA256 over a fixed field concatenation, keyed
   * with the secret API key. The field list differs between charges and
   * invoices, so we build the string that matches the object we received.
   */
  parseWebhook({ body, headers }: WebhookInput): WebhookEvent {
    const payload = (body ?? null) as (TapCharge & TapInvoice) | null;
    const providerId = payload?.id;
    if (!providerId) return { ok: true, ignored: true };

    if (this.cfg.verifyWebhook) {
      const provided = headers.get('hashstring') || headers.get('x-tap-hashstring');
      if (!provided) {
        console.warn(
          '[payments] Tap webhook arrived without a `hashstring` header — rejected. ' +
            'Set TAP_WEBHOOK_VERIFY=off only for local debugging.',
        );
        return { ok: false, error: 'missing_signature' };
      }
      const expected = this.expectedHash(payload);
      if (!expected || !safeEqualHex(provided, expected)) {
        return { ok: false, error: 'bad_signature' };
      }
    }

    const isInvoice = providerId.startsWith('inv_');
    const status = mapStatusForId(providerId, payload?.status);
    const charge: TapCharge | undefined = isInvoice
      ? payload?.charge ??
        payload?.transactions?.find((t) => mapChargeStatus(t.status) === 'paid')
      : (payload as TapCharge | null) ?? undefined;

    return {
      ok: true,
      providerId,
      status,
      method: readMethod(charge),
      paidAt:
        status === 'paid'
          ? toIso(charge?.transaction?.created ?? payload?.created)
          : undefined,
    };
  }

  /** Rebuild the `hashstring` Tap should have sent for this payload. */
  private expectedHash(payload: (TapCharge & TapInvoice) | null): string | null {
    if (!payload?.id || payload.amount === undefined || !payload.currency) return null;
    const amount = hashAmount(payload.amount, payload.currency);
    const toHash = payload.id.startsWith('inv_')
      ? `x_id${payload.id}x_amount${amount}x_currency${payload.currency}` +
        `x_status${payload.status ?? ''}x_created${payload.created ?? ''}`
      : `x_id${payload.id}x_amount${amount}x_currency${payload.currency}` +
        `x_gateway_reference${payload.reference?.gateway ?? ''}` +
        `x_payment_reference${payload.reference?.payment ?? ''}` +
        `x_status${payload.status ?? ''}` +
        `x_created${payload.transaction?.created ?? ''}`;
    return createHmac('sha256', this.cfg.secretKey).update(toHash).digest('hex');
  }
}

/** Constant-time compare of two hex digests (length-safe). */
function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim().toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.trim().toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
