// VIORA — Channel webhook listener (real-time inbound).
//
//   POST /api/channels/webhook/[platform]
//
// The single entry point external channels (Almosafer today) call to notify
// VIORA of bookings and cancellations in REAL TIME — no iCal polling delay.
// The flow:
//   1. Read the RAW body (needed for HMAC signature verification).
//   2. Verify the channel's signature (per-link secret > env secret; skipped
//      only when no secret is configured, for local dev).
//   3. Normalize the platform-specific payload into VIORA's canonical model.
//   4. Hand it to the shared inbound processor, which upserts/cancels the
//      booking, releases/blocks availability, runs the cancellation engine,
//      pushes availability outward, and notifies operations.
//
// Idempotent: channels retry webhooks, and the processor is safe to re-run.
// Auth is by signature, NOT by session — the caller is a machine, not a user.

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  verifyAlmosaferSignature,
  normalizeAlmosaferWebhook,
  readAlmosaferConfig,
} from '@/lib/channels/almosafer';
import { processInboundBooking } from '@/lib/channels/inbound';
import { assertWebhookConfigured } from '@/lib/channels/access';
import type { ChannelPlatform } from '@/types';

export const dynamic = 'force-dynamic';

const SUPPORTED: ChannelPlatform[] = ['almosafer'];

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ platform: string }> },
) {
  const { platform } = await ctx.params;

  if (!SUPPORTED.includes(platform as ChannelPlatform)) {
    return json({ ok: false, error: `unsupported_platform:${platform}` }, 404);
  }

  // 1) Raw body for signature verification (must read before JSON parse).
  const raw = await req.text();
  const signature =
    req.headers.get('x-almosafer-signature') ||
    req.headers.get('x-signature') ||
    req.headers.get('x-webhook-signature');

  // Resolve an optional per-link secret via the listing id header, so
  // different accounts can carry different secrets.
  const listingId = req.headers.get('x-almosafer-listing') || undefined;
  let linkSecret: string | undefined;
  if (listingId) {
    const link = await prisma.channelLink
      .findFirst({
        where: { platform: platform as ChannelPlatform, externalListingId: listingId },
        select: { webhookSecret: true },
      })
      .catch(() => null);
    linkSecret = link?.webhookSecret ?? undefined;
  }

  // 2) Verify signature (constant-time).
  //
  // A secret must exist at all: verifyAlmosaferSignature accepts everything
  // when none is configured, which would let an unsigned request create and
  // cancel real bookings. Fail closed before reaching that path.
  const envSecret = readAlmosaferConfig().webhookSecret;
  const configured = assertWebhookConfigured(linkSecret ?? envSecret);
  if (!configured.ok) {
    return json({ ok: false, error: 'webhook_not_configured' }, configured.status ?? 503);
  }

  const verified = verifyAlmosaferSignature(raw, signature, { linkSecret, envSecret });
  if (!verified) {
    return json({ ok: false, error: 'invalid_signature' }, 401);
  }

  // Parse JSON after verification.
  let payload: Record<string, unknown>;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  // 3) Normalize. If the payload omits the unit, resolve via the listing id.
  let fallbackUnitId: string | undefined;
  if (listingId) {
    const link = await prisma.channelLink
      .findFirst({
        where: { platform: platform as ChannelPlatform, externalListingId: listingId },
        select: { unitId: true },
      })
      .catch(() => null);
    fallbackUnitId = link?.unitId ?? undefined;
  }

  const normalized = normalizeAlmosaferWebhook(payload, fallbackUnitId);
  if (!normalized) {
    // Unknown event type — acknowledge so the channel stops retrying, but flag.
    return json({ ok: true, ignored: true, reason: 'unrecognized_event' }, 202);
  }

  // 4) Apply through the shared inbound processor.
  const result = await processInboundBooking(normalized);

  const status = result.ok ? 200 : result.action === 'conflict' ? 409 : 422;
  return json(
    {
      ok: result.ok,
      platform,
      action: result.action,
      bookingId: result.bookingId,
      message: result.message,
      receivedAt: new Date().toISOString(),
    },
    status,
  );
}

// A GET is handy for connectivity checks from the channel's dashboard.
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ platform: string }> },
) {
  const { platform } = await ctx.params;
  const supported = SUPPORTED.includes(platform as ChannelPlatform);
  return json({
    ok: supported,
    platform,
    supported,
    live: Boolean(readAlmosaferConfig().apiUrl),
    message: supported
      ? `webhook جاهز لاستقبال أحداث ${platform}`
      : `المنصة غير مدعومة: ${platform}`,
  });
}
