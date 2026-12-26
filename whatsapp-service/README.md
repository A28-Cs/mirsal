# VIORA — WhatsApp Gateway (whatsapp-web.js)

A small standalone service that runs **WhatsApp Web** (via
[`whatsapp-web.js`](https://wwebjs.dev/) + Puppeteer) in a long-lived process and
exposes a tiny HTTP API. The main VIORA app talks to it like any other
messaging provider (OurSMS, Resend), so swapping it for the **official WhatsApp
Business Cloud API** later is just a config change — no app code changes.

> ⚠️ **Testing only.** `whatsapp-web.js` is an *unofficial* client. WhatsApp may
> block the number. Use a test/secondary number while experimenting. Production
> will use the official WhatsApp Business API.

## Why a separate service?

`whatsapp-web.js` needs a real (headless) browser and a persistent login
session on disk. Next.js API routes are short-lived/serverless, so they can't
host it. This gateway keeps WhatsApp connected and VIORA calls it over HTTP.

## Run it

```bash
cd whatsapp-service
cp .env.example .env        # then edit the values (set a token!)
npm install                 # installs whatsapp-web.js + Chromium
npm start
```

On first start the log prints a **QR code is ready** message. Open the QR via
`GET /qr` (returns a PNG data-URL) or use the VIORA dashboard panel
(**القنوات → واتساب**), then scan it from your phone:
**WhatsApp → الأجهزة المرتبطة → ربط جهاز**.

Once you see `[wa] client is READY`, the gateway can send messages.

## API

All routes except `/health` require `Authorization: Bearer <WHATSAPP_SERVICE_TOKEN>`
(when a token is configured).

| Method | Path       | Body              | Description |
|--------|------------|-------------------|-------------|
| GET    | `/health`  | —                 | Liveness + status |
| GET    | `/status`  | —                 | `{ status, ready, info, qr? }` for the UI |
| GET    | `/qr`      | —                 | Current login QR as a PNG data-URL |
| POST   | `/send`    | `{ to, body }`    | Send a text message (`to` = phone or wid) |
| POST   | `/logout`  | —                 | Clear session, force re-pair |

`to` accepts Saudi local numbers (`05XXXXXXXX`), full international digits, or a
raw WhatsApp id (`<digits>@c.us`).

## Wiring VIORA to the gateway

In the **VIORA app** `.env`:

```bash
MESSAGE_WHATSAPP_PROVIDER=wwebjs
WHATSAPP_SERVICE_URL=http://localhost:4500
WHATSAPP_SERVICE_TOKEN=<same token as the gateway>
```

If these are unset, VIORA falls back to the **mock** WhatsApp provider (messages
are logged, never actually sent) — so the rest of the app keeps working.
