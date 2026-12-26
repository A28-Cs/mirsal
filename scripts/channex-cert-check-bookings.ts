import { resolveChannexConfig } from '../src/lib/settings/app-settings';
async function main() {
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new Error('not configured');

  console.log('--- /booking_revisions (no filter) ---');
  const r1 = await fetch(`${cfg.baseUrl}/booking_revisions`, { headers: { 'user-api-key': cfg.apiKey } });
  console.log(r1.status, JSON.stringify(await r1.json(), null, 2));

  console.log('\n--- /bookings?filter[property_id]=e6db58e7... ---');
  const r2 = await fetch(`${cfg.baseUrl}/bookings?filter[property_id]=e6db58e7-141c-43da-957f-d9cf6399b6cf`, { headers: { 'user-api-key': cfg.apiKey } });
  console.log(r2.status, JSON.stringify(await r2.json(), null, 2));
}
main();
