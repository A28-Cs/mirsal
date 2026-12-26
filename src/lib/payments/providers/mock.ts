// VIORA — mock payment provider (dev/sandbox)
//
// Never contacts a real gateway. Generates a synthetic invoice id + a sandbox
// checkout URL so the whole pipeline (DB persistence, sending the link to the
// guest, status display) behaves exactly as in production. Status reads return
// 'initiated' (the sandbox checkout page can be used to simulate paying).

import { randomBytes } from 'crypto';
import type {
  PaymentProviderClient,
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentStatusReading,
  WebhookEvent,
  SaveCardInput,
  SaveCardResult,
  AuthorizeReading,
  ChargeTokenInput,
  ChargeTokenResult,
} from '../types';

export class MockPaymentProvider implements PaymentProviderClient {
  readonly name = 'mock';
  readonly live = false;

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const id = `mock-inv-${randomBytes(8).toString('hex')}`;
    // A self-hosted sandbox checkout page (served by the app) lets the team
    // visualise / simulate the guest flow without any real gateway.
    //
    // Prefer the explicit base (input.baseUrl from the request origin, then
    // APP_BASE_URL). If neither is set we emit a RELATIVE url ("/pay/...") so the
    // link still resolves correctly whatever host the app is served from
    // (sandbox preview, localhost, custom domain, ...).
    const base = input.baseUrl || process.env.APP_BASE_URL || '';
    const url = `${base}/pay/${id}`;
    console.log(
      `\n[PAY][DEV] mock invoice ${id} amount=${input.amount} ${input.currency} ` +
        `desc="${input.description}" url=${url}\n`,
    );
    return { ok: true, providerId: id, url, status: 'initiated' };
  }

  async readStatus(_providerId: string): Promise<PaymentStatusReading> {
    return { ok: true, status: 'initiated' };
  }

  /**
   * No real gateway calls the webhook in mock mode — the sandbox /pay page goes
   * through /api/payments/[id]/simulate instead. Anything that does arrive is
   * accepted and ignored so a misconfigured gateway can't mutate mock data.
   */
  parseWebhook(): WebhookEvent {
    return { ok: true, ignored: true };
  }

  // --- Saved-card recurring billing (simulated) ---

  /**
   * Simulate Tap's hosted card-save: no real gateway, so we redirect the payer
   * straight back to the success URL with a synthetic `tap_id`, mimicking how
   * Tap appends the authorize id to the redirect. The trial callback page then
   * calls readAuthorize with that id and gets a fake saved card.
   */
  async saveCard(input: SaveCardInput): Promise<SaveCardResult> {
    const id = `mock-auth-${randomBytes(8).toString('hex')}`;
    const base = input.baseUrl || process.env.APP_BASE_URL || '';
    let url: string;
    if (input.successUrl) {
      const sep = input.successUrl.includes('?') ? '&' : '?';
      url = `${input.successUrl}${sep}tap_id=${id}`;
    } else {
      url = `${base}/pay/save/${id}`;
    }
    console.log(
      `\n[PAY][DEV] mock save-card ${id} ${input.currency} ref=${input.reference} url=${url}\n`,
    );
    return { ok: true, providerId: id, url };
  }

  async readAuthorize(providerId: string): Promise<AuthorizeReading> {
    return {
      ok: true,
      captured: true,
      card: {
        customerId: `mock-cus-${providerId.slice(-8)}`,
        cardId: `mock-card-${providerId.slice(-8)}`,
        paymentAgreementId: `mock-pa-${providerId.slice(-8)}`,
        brand: 'visa',
        last4: '4242',
      },
    };
  }

  async voidAuthorize(_providerId: string): Promise<{ ok: boolean }> {
    return { ok: true };
  }

  /** Always succeeds — lets local/dev testing exercise the full
   * cancellation-voids-payment-link flow without a real Tap sandbox. */
  async voidPayment(_providerId: string): Promise<{ ok: boolean }> {
    return { ok: true };
  }

  /**
   * Simulate an off-session renewal charge. Always succeeds, EXCEPT when the
   * saved card's last4 is '0000' — a deliberate test hook for exercising the
   * failed-renewal retry/suspend path without a real gateway.
   */
  async chargeToken(input: ChargeTokenInput): Promise<ChargeTokenResult> {
    const id = `mock-chg-${randomBytes(8).toString('hex')}`;
    if (input.card.last4 === '0000') {
      return { ok: false, status: 'failed', error: 'mock_card_declined' };
    }
    return {
      ok: true,
      providerId: id,
      status: 'paid',
      method: input.card.brand || 'visa',
      paidAt: new Date().toISOString(),
    };
  }
}
