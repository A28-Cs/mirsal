/**
 * VIORA — WhatsApp gateway service (whatsapp-web.js)
 * ===================================================
 *
 * whatsapp-web.js drives WhatsApp Web through a real (headless) browser via
 * Puppeteer. That requires a long-lived process and a persistent session on
 * disk — which does NOT fit Next.js's short-lived serverless API routes. So we
 * run WhatsApp here, in a small standalone Express service, and the VIORA app
 * talks to it over HTTP (exactly like it talks to OurSMS / Resend).
 *
 * Endpoints (all under an optional bearer token — WHATSAPP_SERVICE_TOKEN):
 *   GET  /health                 -> { ok, status, ready }
 *   GET  /status                 -> { status, ready, info, qr? }   (status for the UI)
 *   GET  /qr                      -> { qr }  (data-URL PNG of the current login QR)
 *   POST /send  { to, body }      -> { ok, providerId }   (send a text message)
 *   POST /logout                  -> { ok }   (clear the session, force re-pair)
 *
 * Inbound: when a message arrives and WHATSAPP_INBOUND_WEBHOOK is set, we POST
 * it there (to VIORA) so the app can log/auto-reply later.
 *
 * IMPORTANT (testing vs. official API):
 *   This is for development / feature testing only. whatsapp-web.js is an
 *   UNOFFICIAL client and may get the number blocked. For production VIORA will
 *   switch to the official WhatsApp Business Cloud API — and because the app
 *   talks to a generic provider interface, that switch is a config change only.
 */

'use strict';

const express = require('express');
const qrcode = require('qrcode');
const { Client, LocalAuth } = require('whatsapp-web.js');

// ---- Config -----------------------------------------------------------------
const PORT = Number(process.env.WHATSAPP_SERVICE_PORT || 4500);
const TOKEN = process.env.WHATSAPP_SERVICE_TOKEN || '';
const INBOUND_WEBHOOK = process.env.WHATSAPP_INBOUND_WEBHOOK || '';
const SESSION_DIR = process.env.WHATSAPP_SESSION_DIR || './.wwebjs_auth';

// ---- Service state ----------------------------------------------------------
/** @type {'initializing'|'qr'|'authenticated'|'ready'|'disconnected'|'auth_failure'} */
let status = 'initializing';
let lastQrRaw = null; // raw QR string from wwebjs
let lastQrPng = null; // data-URL PNG render of the QR
let selfInfo = null; // { wid, pushname, platform } once ready

// ---- WhatsApp client --------------------------------------------------------
const client = new Client({
  authStrategy: new LocalAuth({ dataPath: SESSION_DIR }),
  puppeteer: {
    headless: true,
    // Flags required to run Chromium inside containers / sandboxes.
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--disable-gpu',
    ],
  },
});

client.on('qr', async (qr) => {
  status = 'qr';
  lastQrRaw = qr;
  try {
    lastQrPng = await qrcode.toDataURL(qr, { margin: 1, width: 320 });
  } catch {
    lastQrPng = null;
  }
  console.log('[wa] QR code received — scan it from WhatsApp > Linked Devices.');
});

client.on('authenticated', () => {
  status = 'authenticated';
  lastQrRaw = null;
  lastQrPng = null;
  console.log('[wa] authenticated.');
});

client.on('auth_failure', (msg) => {
  status = 'auth_failure';
  console.error('[wa] auth failure:', msg);
});

client.on('ready', () => {
  status = 'ready';
  lastQrRaw = null;
  lastQrPng = null;
  const info = client.info || {};
  selfInfo = {
    wid: info.wid && info.wid._serialized ? info.wid._serialized : null,
    pushname: info.pushname || null,
    platform: info.platform || null,
  };
  console.log('[wa] client is READY as', selfInfo.pushname || selfInfo.wid);
});

client.on('disconnected', (reason) => {
  status = 'disconnected';
  selfInfo = null;
  console.warn('[wa] disconnected:', reason);
  // Try to bring it back up.
  setTimeout(() => client.initialize().catch((e) => console.error('[wa] re-init failed', e)), 3000);
});

// Forward inbound messages to VIORA (if a webhook is configured).
client.on('message', async (msg) => {
  console.log(`[wa] inbound from ${msg.from}: ${String(msg.body).slice(0, 80)}`);
  if (!INBOUND_WEBHOOK) return;
  try {
    await fetch(INBOUND_WEBHOOK, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify({
        from: msg.from,
        to: msg.to,
        body: msg.body,
        timestamp: msg.timestamp,
        id: msg.id && msg.id._serialized ? msg.id._serialized : null,
        type: msg.type,
      }),
    });
  } catch (e) {
    console.error('[wa] inbound webhook failed:', e.message);
  }
});

// ---- Helpers ----------------------------------------------------------------

/**
 * Normalise a phone number into a WhatsApp chat id (`<digits>@c.us`).
 * Saudi local numbers (05XXXXXXXX / 5XXXXXXXX) get the 966 country code.
 */
function toChatId(raw) {
  if (!raw) return null;
  if (String(raw).includes('@')) return String(raw); // already a wid
  let n = String(raw).replace(/[^\d]/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  if (n.startsWith('05')) n = `966${n.slice(1)}`;
  else if (n.startsWith('5') && n.length === 9) n = `966${n}`;
  else if (n.startsWith('0')) n = `966${n.slice(1)}`;
  if (!n) return null;
  return `${n}@c.us`;
}

// ---- HTTP API ---------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '256kb' }));

// Bearer-token guard (skipped for /health so orchestrators can probe freely).
app.use((req, res, next) => {
  if (req.path === '/health') return next();
  if (!TOKEN) return next(); // no token configured -> open (dev only)
  const auth = req.headers.authorization || '';
  const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (provided !== TOKEN) return res.status(401).json({ ok: false, error: 'unauthorized' });
  next();
});

app.get('/health', (req, res) => {
  res.json({ ok: true, status, ready: status === 'ready' });
});

app.get('/status', (req, res) => {
  res.json({
    ok: true,
    status,
    ready: status === 'ready',
    info: selfInfo,
    qr: status === 'qr' ? lastQrPng : null,
  });
});

app.get('/qr', (req, res) => {
  if (status === 'ready') return res.json({ ok: true, qr: null, ready: true });
  if (!lastQrPng) return res.status(202).json({ ok: false, error: 'qr_not_ready', status });
  res.json({ ok: true, qr: lastQrPng, raw: lastQrRaw, status });
});

app.post('/send', async (req, res) => {
  try {
    if (status !== 'ready') {
      return res.status(409).json({ ok: false, error: `not_ready:${status}` });
    }
    const { to, body } = req.body || {};
    if (!to || !body) return res.status(400).json({ ok: false, error: 'missing to/body' });

    const chatId = toChatId(to);
    if (!chatId) return res.status(400).json({ ok: false, error: 'invalid_destination' });

    // Verify the number is on WhatsApp before sending (gives a clearer error).
    const numericId = await client.getNumberId(chatId.replace('@c.us', ''));
    if (!numericId) {
      return res.status(422).json({ ok: false, error: 'not_a_whatsapp_number' });
    }

    const sent = await client.sendMessage(numericId._serialized, String(body));
    res.json({
      ok: true,
      providerId: sent && sent.id && sent.id._serialized ? sent.id._serialized : null,
    });
  } catch (e) {
    console.error('[wa] send failed:', e.message);
    res.status(500).json({ ok: false, error: e.message || 'send_failed' });
  }
});

app.post('/logout', async (req, res) => {
  try {
    await client.logout();
    status = 'disconnected';
    selfInfo = null;
    lastQrPng = null;
    lastQrRaw = null;
    res.json({ ok: true });
    setTimeout(() => client.initialize().catch(() => {}), 1500);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`[wa] VIORA WhatsApp gateway listening on :${PORT}`);
  console.log(`[wa] token ${TOKEN ? 'ENABLED' : 'DISABLED (dev open mode)'} | inbound webhook ${INBOUND_WEBHOOK ? 'set' : 'none'}`);
});

console.log('[wa] initializing WhatsApp client…');
client.initialize().catch((e) => {
  status = 'disconnected';
  console.error('[wa] initialize failed:', e.message);
});
