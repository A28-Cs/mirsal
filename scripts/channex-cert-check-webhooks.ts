// Read-only check: what webhooks (if any) are currently registered with Channex.
import { resolveChannexConfig } from '../src/lib/settings/app-settings';

async function main() {
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new Error('not configured');
  const res = await fetch(`${cfg.baseUrl}/webhooks`, { headers: { 'user-api-key': cfg.apiKey } });
  console.log(res.status);
  console.log(JSON.stringify(await res.json(), null, 2));
}
main();
