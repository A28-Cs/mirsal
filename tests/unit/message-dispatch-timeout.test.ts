// VIORA — dispatchMessage must never block its caller past DISPATCH_TIMEOUT_MS
//
// Every caller (booking creation's welcome message, payment-link creation)
// awaits dispatchMessage before responding to the client. Some provider.send()
// implementations have no timeout of their own (OurSMS) or one longer than
// the client's own request timeout (WhatsApp gateways: 20s vs the client's
// 15s — see lib/data/client.ts), so a slow/hung provider could push the whole
// request past the client's timeout even though the underlying resource
// (booking, payment link) was already created successfully. This was live
// on production as "تعذّر إنشاء الرابط: request_timeout: /api/payments".

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { messageCreate, messageUpdate } = vi.hoisted(() => ({
  messageCreate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'msg-1',
    ...data,
  })),
  messageUpdate: vi.fn(async () => ({})),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    message: { create: messageCreate, update: messageUpdate },
  },
}));

const { getMessageProvider, resolveWhatsAppProvider, resolveEmailProvider, mockSend } = vi.hoisted(
  () => ({
    mockSend: vi.fn(),
    getMessageProvider: vi.fn(),
    resolveWhatsAppProvider: vi.fn(),
    resolveEmailProvider: vi.fn(),
  }),
);

vi.mock('@/lib/messages/provider', () => ({
  getMessageProvider,
  resolveWhatsAppProvider,
  resolveEmailProvider,
}));

describe('dispatchMessage — caps a slow/hung provider instead of blocking forever', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    getMessageProvider.mockReturnValue({ name: 'oursms', send: mockSend });
  });

  it('returns a timeout result once DISPATCH_TIMEOUT_MS elapses, without waiting for the provider', async () => {
    // A provider that never resolves (matches OurSMS's fetch call, which has
    // no AbortSignal timeout of its own).
    mockSend.mockReturnValue(new Promise(() => {}));

    const { dispatchMessage } = await import('@/lib/messages/send');
    const promise = dispatchMessage({ channel: 'sms', to: '+966500000000', body: 'hi' });

    // Not resolved yet — the hung provider call is still "in flight".
    let settled = false;
    promise.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    // Advance past the 8s cap.
    await vi.advanceTimersByTimeAsync(8_000);
    const result = await promise;

    expect(result.ok).toBe(false);
    expect(result.error).toBe('dispatch_timeout');
    // The row was still created up front, so there's an audit trail even for
    // a message that hadn't actually sent by the time we gave up.
    expect(messageCreate).toHaveBeenCalledTimes(1);
  });

  it('returns the real result immediately when the provider answers quickly', async () => {
    mockSend.mockResolvedValue({ ok: true, providerId: 'sms-123' });

    const { dispatchMessage } = await import('@/lib/messages/send');
    const result = await dispatchMessage({ channel: 'sms', to: '+966500000000', body: 'hi' });

    expect(result.ok).toBe(true);
    expect(result.providerId).toBe('sms-123');
    expect(messageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'sent' }) }),
    );
  });

  it('a late-arriving send after the timeout still updates the message row (background completion)', async () => {
    let resolveSend!: (v: { ok: boolean; providerId?: string }) => void;
    mockSend.mockReturnValue(
      new Promise((resolve) => {
        resolveSend = resolve;
      }),
    );

    const { dispatchMessage } = await import('@/lib/messages/send');
    const promise = dispatchMessage({ channel: 'sms', to: '+966500000000', body: 'hi' });
    await vi.advanceTimersByTimeAsync(8_000);
    const result = await promise;
    expect(result.error).toBe('dispatch_timeout');
    expect(messageUpdate).not.toHaveBeenCalled();

    // The real provider finally answers, well after the caller moved on.
    resolveSend({ ok: true, providerId: 'late-1' });
    await vi.runAllTimersAsync();

    expect(messageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'sent', providerId: 'late-1' }),
      }),
    );
  });
});
