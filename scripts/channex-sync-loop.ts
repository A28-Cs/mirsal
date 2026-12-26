// VIORA — Channex ARI sync worker loop (local / demo use)
//
// vercel.json schedules /api/channel-manager/channex/sync-worker once a day
// ("0 0 * * *") as a Vercel Hobby-plan backstop only. In production the real
// drain runs from .github/workflows/channex-sync-cron.yml every 5 minutes
// (no access to run an always-on process on the external server — see
// infra/channex-sync-worker/README.md for the ~10s alternative if that
// changes).
//
// This script is the DEV/DEMO equivalent: it hits the same worker endpoint
// on a short interval so local testing / live demos don't have to wait
// minutes to see a change land. It changes nothing about how the app
// behaves, it only calls the same secret-guarded endpoint the workflow and
// Vercel Cron both call.
//
// Usage:
//   npm run channex:sync-loop                  # every 10s against :3100
//   VERIFY_BASE_URL=http://localhost:3000 npm run channex:sync-loop
//   SYNC_INTERVAL_MS=5000 npm run channex:sync-loop
//
// Stop with Ctrl+C.

const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3100';
const INTERVAL = Number(process.env.SYNC_INTERVAL_MS || 10_000);
const SECRET = process.env.CRON_SECRET;

interface DrainSummary {
  configured: boolean;
  availability: { batched: number; ok: boolean; taskId?: string; error?: string };
  rate: { batched: number; ok: boolean; taskId?: string; error?: string };
}

function stamp(): string {
  // Local wall-clock time, so log lines line up with the screen recording.
  return new Date().toTimeString().slice(0, 8);
}

async function tick(): Promise<void> {
  const url = new URL('/api/channel-manager/channex/sync-worker', BASE);
  if (SECRET) url.searchParams.set('secret', SECRET);

  try {
    const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(30_000) });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: DrainSummary; error?: string } | null;

    if (!res.ok || !json?.ok) {
      console.error(`[${stamp()}] ✗ ${res.status} ${json?.error ?? 'request failed'}`);
      return;
    }

    const d = json.data;
    if (!d?.configured) {
      console.log(`[${stamp()}] – Channex not configured; nothing to drain`);
      return;
    }

    const parts: string[] = [];
    if (d.availability.batched > 0) {
      parts.push(
        d.availability.ok
          ? `availability ×${d.availability.batched} → ${d.availability.taskId}`
          : `availability ×${d.availability.batched} FAILED: ${d.availability.error}`,
      );
    }
    if (d.rate.batched > 0) {
      parts.push(
        d.rate.ok
          ? `rates ×${d.rate.batched} → ${d.rate.taskId}`
          : `rates ×${d.rate.batched} FAILED: ${d.rate.error}`,
      );
    }

    // Quiet ticks are the common case — keep them to one short line so the
    // interesting ones stand out on camera.
    console.log(parts.length ? `[${stamp()}] ✓ ${parts.join(' · ')}` : `[${stamp()}] · idle`);
  } catch (err) {
    console.error(`[${stamp()}] ✗ ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function main() {
  console.log(`Channex sync loop → ${BASE} every ${INTERVAL}ms${SECRET ? '' : ' (no CRON_SECRET set)'}`);
  console.log('Press Ctrl+C to stop.\n');
  // Drain immediately so the first booking doesn't wait a full interval.
  await tick();
  setInterval(() => { void tick(); }, INTERVAL);
}

void main();
