import { resolveChannexConfig } from '../src/lib/settings/app-settings';
async function main() {
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new Error('not configured');
  const res = await fetch(`${cfg.baseUrl}/booking_revisions?filter[property_id]=e6db58e7-141c-43da-957f-d9cf6399b6cf`, {
    headers: { 'user-api-key': cfg.apiKey },
  });
  console.log(res.status);
  console.log(JSON.stringify(await res.json(), null, 2));
}
main();
