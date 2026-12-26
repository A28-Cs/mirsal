# Channex sync worker (external, always-on)

Standalone container that drains the Channex outbox every ~10s by calling
`POST /api/channel-manager/channex/sync-worker` on your running production
app. It does **not** contain the app itself — just a tiny curl loop — so it
deploys independently of how VIORA_web itself is hosted (Vercel, this same
external server, both).

Why this exists instead of relying on `vercel.json`'s cron: Vercel's Hobby
plan only allows a daily cron entry, but the sync engine is designed to be
drained every few seconds (see `../../docs/CHANNEX_ARI_SYNC.md`). This
container is the real drainer; the Vercel cron can stay as a harmless daily
backstop.

## Deploy

Needs two env vars:

- `SYNC_TARGET_URL` — the public sync-worker URL, e.g.
  `https://vioraops.vip/api/channel-manager/channex/sync-worker`
- `CRON_SECRET` — same secret the app already uses for `automations/cron`

### Plain Docker / docker-compose

```bash
cd infra/channex-sync-worker
CRON_SECRET=your-secret docker compose up -d --build
```

### Panel-based hosts (Coolify, Dokploy, EasyPanel, CapRover, etc.)

Point a new "Docker Compose" or "Dockerfile" service at this folder
(`VIORA_web/infra/channex-sync-worker`), set `SYNC_TARGET_URL` and
`CRON_SECRET` in the panel's env var UI, deploy. No exposed port needed —
it makes outbound requests only.

## Verify it's draining

```bash
docker logs -f <container-name>
```

Quiet ticks print `OK {"ok":true,...}`; a booking/price change should show
up as a non-empty `availability`/`rate` batch within one interval (~10s).
