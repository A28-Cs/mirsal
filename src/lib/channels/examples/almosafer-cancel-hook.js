/**
 * VIORA — Almosafer `booking.cancelled` webhook validation + logistics hook.
 * ---------------------------------------------------------------------------
 * A self-contained, framework-agnostic reference you can drop into ANY webhook
 * controller (Express, Fastify, a Next.js Route Handler, a Lambda, etc.) to:
 *
 *   1. Verify the incoming Almosafer signature (HMAC-SHA256 of the RAW body,
 *      constant-time) — this is byte-for-byte the same scheme VIORA's
 *      production listener uses (see src/lib/channels/almosafer.ts).
 *   2. Detect a `booking.cancelled` event.
 *   3. Execute the secondary logistics: free the calendar, flag the unit as
 *      "Needs Cleaning", dispatch the cleaning task and notify operations —
 *      by delegating to VIORA's Cancellation Processing Engine.
 *
 * The signature/verification and event-detection are dependency-free (Node's
 * built-in `crypto` only) so you can copy just the top half into a plain
 * Node service. The logistics call at the bottom shows how to hand off to the
 * VIORA engine when running inside the app.
 *
 * IMPORTANT: verification MUST run against the RAW request body string, before
 * any JSON parsing/re-serialization — re-stringifying JSON changes bytes and
 * breaks the HMAC.
 */

'use strict';

const { createHmac, timingSafeEqual } = require('crypto');

/**
 * Verify an Almosafer webhook signature.
 * HMAC-SHA256(rawBody, secret) as hex, optional "sha256=" prefix, compared in
 * constant time. Returns true/false. When no secret is configured it returns
 * true (dev/sandbox parity with VIORA) — set a secret in production.
 *
 * @param {string}  rawBody  The exact raw request body string.
 * @param {string|null} signature  Value of x-almosafer-signature (or x-signature).
 * @param {string}  secret   The per-link or env webhook secret.
 * @returns {boolean}
 */
function verifyAlmosaferSignature(rawBody, signature, secret) {
  if (!secret) return true; // unconfigured (dev) — accept, like VIORA.
  if (!signature) return false;

  const expected = createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex');
  const provided = signature.startsWith('sha256=')
    ? signature.slice(7)
    : signature;

  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Map Almosafer's event string onto VIORA's lifecycle enum. */
function mapEvent(raw) {
  const e = String(raw || '').toLowerCase();
  if (e.includes('cancel')) return 'cancelled';
  if (e.includes('updat') || e.includes('modif') || e.includes('amend')) return 'updated';
  if (e.includes('creat') || e.includes('new') || e.includes('confirm')) return 'created';
  return null;
}

/** Extract the identity fields the engine needs to resolve the booking. */
function extractCancellation(payload, fallbackUnitId) {
  const b = payload.booking || {};
  return {
    externalUid: String(b.id || b.reference || payload.id || ''),
    unitId: String(b.unit_id || b.unitId || payload.unit_id || fallbackUnitId || ''),
    reason: b.cancel_reason || 'cancelled_via_api',
  };
}

/**
 * The controller hook. Wire this into your webhook route.
 *
 * @param {object} args
 * @param {string} args.rawBody   Raw request body string (pre-parse).
 * @param {string|null} args.signature  x-almosafer-signature header.
 * @param {string} args.secret    Webhook secret (per-link preferred, else env).
 * @param {string} [args.fallbackUnitId]  Unit resolved from x-almosafer-listing.
 * @param {(input:{unitId:string,externalUid:string,reason:string}) => Promise<any>} args.processCancellation
 *        VIORA's engine entry point. Inside the app, import it:
 *          import { processCancellation } from '@/lib/channels/cancellation-engine';
 * @returns {Promise<{status:number, body:object}>}
 */
async function handleAlmosaferWebhook(args) {
  const { rawBody, signature, secret, fallbackUnitId, processCancellation } = args;

  // 1) Signature — reject tampered/forged calls.
  if (!verifyAlmosaferSignature(rawBody, signature, secret)) {
    return { status: 401, body: { ok: false, error: 'invalid_signature' } };
  }

  // Parse AFTER verification.
  let payload;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return { status: 400, body: { ok: false, error: 'invalid_json' } };
  }

  // 2) Only act on cancellations here.
  const event = mapEvent(payload.event || payload.type || (payload.booking && payload.booking.status));
  if (event !== 'cancelled') {
    // Acknowledge so Almosafer stops retrying; other events go elsewhere.
    return { status: 202, body: { ok: true, ignored: true, reason: `not_a_cancellation:${event || 'unknown'}` } };
  }

  const cancel = extractCancellation(payload, fallbackUnitId);
  if (!cancel.unitId || !cancel.externalUid) {
    return { status: 422, body: { ok: false, error: 'missing_unit_or_uid' } };
  }

  // 3) Secondary logistics — delegate to the engine. It (atomically):
  //    releases the calendar, cancels open cleaning tasks, flags the unit
  //    "Needs Cleaning", dispatches a turnover cleaning task, notifies ops,
  //    re-pushes availability and writes an audit log line.
  const result = await processCancellation({
    unitId: cancel.unitId,
    externalUid: cancel.externalUid,
    reason: cancel.reason,
  });

  return {
    status: result.ok ? 200 : 422,
    body: {
      ok: result.ok,
      action: result.processed ? 'cancelled' : 'skipped',
      bookingId: result.bookingId,
      unitFlaggedForCleaning: result.unitFlaggedForCleaning,
      cleaningTaskId: result.cleaningTaskId,
      tasksCancelled: result.tasksCancelled,
      message: result.message,
    },
  };
}

// ---------------------------------------------------------------------------
// Example: Express controller wiring (raw body is essential for HMAC).
// ---------------------------------------------------------------------------
//
//   const express = require('express');
//   const app = express();
//   // Capture the RAW body for signature verification:
//   app.use('/webhooks/almosafer', express.raw({ type: '*/*' }));
//
//   app.post('/webhooks/almosafer', async (req, res) => {
//     const rawBody = req.body.toString('utf8');
//     const { status, body } = await handleAlmosaferWebhook({
//       rawBody,
//       signature: req.get('x-almosafer-signature'),
//       secret: process.env.ALMOSAFER_WEBHOOK_SECRET,
//       fallbackUnitId: undefined, // or resolve from x-almosafer-listing
//       processCancellation: require('../cancellation-engine').processCancellation,
//     });
//     res.status(status).json(body);
//   });

module.exports = {
  verifyAlmosaferSignature,
  mapEvent,
  extractCancellation,
  handleAlmosaferWebhook,
};
