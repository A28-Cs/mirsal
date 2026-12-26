#!/bin/sh
# Drains the Channex outbox by hitting /api/channel-manager/channex/sync-worker
# on a short interval — the near-real-time cadence the sync engine was
# designed for (see docs/CHANNEX_ARI_SYNC.md), independent of Vercel's
# Hobby-plan daily cron limit.
set -eu

: "${SYNC_TARGET_URL:?Set SYNC_TARGET_URL, e.g. https://vioraops.vip/api/channel-manager/channex/sync-worker}"
: "${CRON_SECRET:?Set CRON_SECRET (same secret the app uses for automations/cron and this endpoint)}"
INTERVAL="${SYNC_INTERVAL_SECONDS:-10}"

echo "Channex sync loop -> ${SYNC_TARGET_URL} every ${INTERVAL}s"

while true; do
  ts=$(date +%H:%M:%S)
  status=$(curl -sS -o /tmp/body.txt -w '%{http_code}' --max-time 30 \
    -X POST "${SYNC_TARGET_URL}?secret=${CRON_SECRET}" || echo "000")

  if [ "$status" = "200" ]; then
    body=$(cat /tmp/body.txt 2>/dev/null || echo "")
    echo "[$ts] OK ${body}"
  else
    echo "[$ts] FAILED (HTTP ${status}): $(cat /tmp/body.txt 2>/dev/null || echo 'no response')"
  fi

  sleep "$INTERVAL"
done
