// One-off script for Channex's PMS certification "Setup Testing Property" step.
// Creates: 1 property ("Test Property - VIORA", USD) + 2 room types (Twin,
// Double; occ 2 each) + 2 rate plans per room type (Best Available Rate @100,
// Bed & Breakfast Rate @120) — exactly the fixture Channex's cert form asks
// for. Prints every id so they can be pasted into the certification form.
//
// Not reusing ChannexChannelManagerProvider.provisionUnit() because that
// helper only creates a single rate plan per room type; certification needs
// two per room type, so this script talks to the Channex API directly using
// the same request shapes.
//
// Usage: npx tsx --env-file=.env scripts/channex-cert-test-property.ts

import { resolveChannexConfig } from '../src/lib/settings/app-settings';

async function req<T>(baseUrl: string, apiKey: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'user-api-key': apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const json = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const errObj = (json as { errors?: { detail?: string; title?: string } })?.errors;
    throw new Error(errObj?.detail || errObj?.title || `channex_http_${res.status}: ${JSON.stringify(json)}`);
  }
  return json as T;
}

async function createRoomType(
  baseUrl: string,
  apiKey: string,
  propertyId: string,
  title: string,
  occAdults: number,
): Promise<string> {
  const data = await req<{ data?: { id?: string } }>(baseUrl, apiKey, '/room_types', {
    room_type: {
      property_id: propertyId,
      title,
      count_of_rooms: 1,
      occ_adults: occAdults,
      occ_children: 0,
      occ_infants: 0,
      default_occupancy: occAdults,
    },
  });
  const id = data.data?.id;
  if (!id) throw new Error(`no_room_type_id for ${title}`);
  return id;
}

async function createRatePlan(
  baseUrl: string,
  apiKey: string,
  propertyId: string,
  roomTypeId: string,
  title: string,
  rate: string,
  occAdults: number,
): Promise<string> {
  const data = await req<{ data?: { id?: string } }>(baseUrl, apiKey, '/rate_plans', {
    rate_plan: {
      title,
      property_id: propertyId,
      room_type_id: roomTypeId,
      currency: 'USD',
      sell_mode: 'per_room',
      rate_mode: 'manual',
      options: [{ occupancy: occAdults, is_primary: true, rate }],
    },
  });
  const id = data.data?.id;
  if (!id) throw new Error(`no_rate_plan_id for ${title}`);
  return id;
}

async function main() {
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) {
    throw new Error('Channex not configured (missing baseUrl/apiKey in app_settings or env)');
  }
  const { baseUrl, apiKey } = cfg as { baseUrl: string; apiKey: string };

  console.log('Creating property...');
  const propertyData = await req<{ data?: { id?: string } }>(baseUrl, apiKey, '/properties', {
    property: {
      title: 'Test Property - VIORA',
      currency: 'USD',
      timezone: 'Asia/Riyadh',
      country_code: 'SA',
      address: '',
      city: '',
      email: 'ops@vioraops.vip',
    },
  });
  const propertyId = propertyData.data?.id;
  if (!propertyId) throw new Error('no_property_id');
  console.log('Property ID:', propertyId);

  console.log('Creating Twin Room room type...');
  const twinRoomId = await createRoomType(baseUrl, apiKey, propertyId, 'Twin Room', 2);
  console.log('Twin Room ID:', twinRoomId);

  console.log('Creating Twin Room rate plans...');
  const twinBarId = await createRatePlan(baseUrl, apiKey, propertyId, twinRoomId, 'Best Available Rate', '100.00', 2);
  const twinBbId = await createRatePlan(baseUrl, apiKey, propertyId, twinRoomId, 'Bed & Breakfast Rate', '120.00', 2);
  console.log('Twin Room Best Available Rate ID:', twinBarId);
  console.log('Twin Room Bed & Breakfast Rate ID:', twinBbId);

  console.log('Creating Double Room room type...');
  const doubleRoomId = await createRoomType(baseUrl, apiKey, propertyId, 'Double Room', 2);
  console.log('Double Room ID:', doubleRoomId);

  console.log('Creating Double Room rate plans...');
  const doubleBarId = await createRatePlan(baseUrl, apiKey, propertyId, doubleRoomId, 'Best Available Rate', '100.00', 2);
  const doubleBbId = await createRatePlan(baseUrl, apiKey, propertyId, doubleRoomId, 'Bed & Breakfast Rate', '120.00', 2);
  console.log('Double Room Best Available Rate ID:', doubleBarId);
  console.log('Double Room Bed & Breakfast Rate ID:', doubleBbId);

  console.log('\n--- Summary for the Channex certification form ---');
  console.log('Property ID at Channex:', propertyId);
  console.log('Twin Room ID at Channex:', twinRoomId);
  console.log('Twin Room Best Available Rate ID at Channex:', twinBarId);
  console.log('Twin Room Bed & Breakfast Rate ID at Channex:', twinBbId);
  console.log('Double Room ID at Channex:', doubleRoomId);
  console.log('Double Room Best Available Rate ID at Channex:', doubleBarId);
  console.log('Double Room Bed & Breakfast Rate ID at Channex:', doubleBbId);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('FAILED:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
