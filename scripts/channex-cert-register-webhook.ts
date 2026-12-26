// Registers a Channex webhook scoped ONLY to the certification test property
// (e6db58e7), pointing at the already-confirmed-live callback URL used by
// the pre-existing production/staging webhook. is_global: false, so this
// cannot affect deliveries for any other property.
import { resolveChannexConfig } from '../src/lib/settings/app-settings';

const PROPERTY_ID = 'e6db58e7-141c-43da-957f-d9cf6399b6cf';
const CALLBACK_URL = 'https://viora-jet.vercel.app/api/channel-manager/channex/webhook';

async function main() {
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new Error('not configured');
  const res = await fetch(`${cfg.baseUrl}/webhooks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'user-api-key': cfg.apiKey },
    body: JSON.stringify({
      webhook: {
        callback_url: CALLBACK_URL,
        event_mask: '*',
        property_id: PROPERTY_ID,
        is_global: false,
        headers: { 'X-Viora-Channex-Secret': process.env.CHANNEX_WEBHOOK_SECRET },
        is_active: true,
        send_data: true,
      },
    }),
  });
  console.log(res.status);
  console.log(JSON.stringify(await res.json(), null, 2));
}
main();
