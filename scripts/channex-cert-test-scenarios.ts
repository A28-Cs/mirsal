// Channex PMS certification — "Execute test scenarios" (tests 1-4, 9-10).
// Runs the exact values from https://docs.channex.io/api-v.1-documentation/
// pms-certification-tests#execute-test-scenarios against the test property
// created by scripts/channex-cert-test-property.ts, and prints each
// response's task id for pasting into the certification form.
//
// Tests 5-8 (min_stay / stop_sell / closed_to_arrival / closed_to_departure /
// max_stay) are intentionally NOT run here — VIORA's Channex integration
// only pushes `availability` and `rate` (see providers/channex.ts
// pushAvailability/pushRestrictions); those restriction types have no
// corresponding PMS UI action to "perform" per Channex's own test
// instructions, so they're declared unsupported in the Extra Notes answers
// instead of being faked with direct API calls.
//
// Usage: npx tsx --env-file=.env scripts/channex-cert-test-scenarios.ts

import { resolveChannexConfig } from '../src/lib/settings/app-settings';

const PROPERTY_ID = 'e6db58e7-141c-43da-957f-d9cf6399b6cf';
const TWIN_ROOM_ID = '5c004bdd-354b-4625-809c-e48e929c4e45';
const TWIN_BAR_ID = 'b88c1d4c-354f-44c7-8fb0-c5dcd531f436';
const TWIN_BB_ID = '520cfabf-a65e-40eb-a3c2-148b6776fbc1';
const DOUBLE_ROOM_ID = '64d05a2c-6746-4045-84e8-6f3c2e762057';
const DOUBLE_BAR_ID = '5876014b-2b39-47e1-9c70-f7deb6b77c9e';
const DOUBLE_BB_ID = '29cb6bcf-84f0-49b8-8f2c-776099f4a2f4';

let baseUrl = '';
let apiKey = '';

async function post(path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'user-api-key': apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const errObj = (json as { errors?: { detail?: string; title?: string } })?.errors;
    throw new Error(errObj?.detail || errObj?.title || `channex_http_${res.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

/** Handles both `{data: {id}}` and `{data: [{id}]}` task response shapes. */
function taskId(json: unknown): string {
  const data = (json as { data?: unknown })?.data;
  if (Array.isArray(data)) return (data[0] as { id?: string })?.id ?? 'NO_ID';
  return (data as { id?: string })?.id ?? 'NO_ID';
}

async function run(label: string, path: string, body: unknown) {
  console.log(`\n--- ${label} ---`);
  const json = await post(path, body);
  console.log(JSON.stringify(json, null, 2));
  console.log(`${label} TASK ID:`, taskId(json));
  return taskId(json);
}

// 500 days starting tomorrow, split into 10 alternating blocks so values
// vary "like a real hotel" per Channex's requirement, while staying a
// single API call.
function dateRangeBlocks(startOffsetDays: number, totalDays: number, blocks: number) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() + startOffsetDays);
  const blockLen = Math.floor(totalDays / blocks);
  const ranges: { date_from: string; date_to: string }[] = [];
  for (let b = 0; b < blocks; b++) {
    const from = new Date(start);
    from.setUTCDate(from.getUTCDate() + b * blockLen);
    const to = new Date(from);
    to.setUTCDate(to.getUTCDate() + blockLen - 1);
    ranges.push({ date_from: from.toISOString().slice(0, 10), date_to: to.toISOString().slice(0, 10) });
  }
  return ranges;
}

async function main() {
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new Error('Channex not configured');
  baseUrl = cfg.baseUrl;
  apiKey = cfg.apiKey;

  const results: Record<string, string> = {};

  // --- Test 1: Full Data Update (Full Sync) — 500 days, varying values ---
  const availBlocks = dateRangeBlocks(1, 500, 10);
  const availPattern = [5, 12, 2, 8, 15, 3, 10, 6, 1, 9]; // varies per block, not flat
  results['Test 1a (full sync availability)'] = await run('Test 1a: Full sync availability (500d)', '/availability', {
    values: [TWIN_ROOM_ID, DOUBLE_ROOM_ID].flatMap((roomId, ri) =>
      availBlocks.map((r, i) => ({
        property_id: PROPERTY_ID,
        room_type_id: roomId,
        availability: availPattern[(i + ri) % availPattern.length],
        ...r,
      })),
    ),
  });

  const rateBlocks = dateRangeBlocks(1, 500, 10);
  const ratePattern = [100, 145, 90, 210, 130, 175, 95, 250, 120, 160]; // varies per block
  results['Test 1b (full sync rates)'] = await run('Test 1b: Full sync rates (500d)', '/restrictions', {
    values: [TWIN_BAR_ID, TWIN_BB_ID, DOUBLE_BAR_ID, DOUBLE_BB_ID].flatMap((planId, pi) =>
      rateBlocks.map((r, i) => ({
        property_id: PROPERTY_ID,
        rate_plan_id: planId,
        rate: (ratePattern[(i + pi) % ratePattern.length] + pi * 10).toFixed(2),
        ...r,
      })),
    ),
  });

  // --- Test 2: Single Date Update for Single Rate ---
  results['Test 2'] = await run('Test 2: Single date, single rate', '/restrictions', {
    values: [{ property_id: PROPERTY_ID, rate_plan_id: TWIN_BAR_ID, date: '2026-11-22', rate: '333.00' }],
  });

  // --- Test 3: Single Date Update for Multiple Rates (batched, 1 call) ---
  results['Test 3'] = await run('Test 3: Single date, multiple rates (batched)', '/restrictions', {
    values: [
      { property_id: PROPERTY_ID, rate_plan_id: TWIN_BAR_ID, date: '2026-11-21', rate: '333.00' },
      { property_id: PROPERTY_ID, rate_plan_id: DOUBLE_BAR_ID, date: '2026-11-25', rate: '444.00' },
      { property_id: PROPERTY_ID, rate_plan_id: DOUBLE_BB_ID, date: '2026-11-29', rate: '456.23' },
    ],
  });

  // --- Test 4: Multiple Date Update for Multiple Rates (batched, 1 call) ---
  results['Test 4'] = await run('Test 4: Multiple date ranges, multiple rates (batched)', '/restrictions', {
    values: [
      { property_id: PROPERTY_ID, rate_plan_id: TWIN_BAR_ID, date_from: '2026-11-01', date_to: '2026-11-10', rate: '241.00' },
      { property_id: PROPERTY_ID, rate_plan_id: DOUBLE_BAR_ID, date_from: '2026-11-10', date_to: '2026-11-16', rate: '312.66' },
      { property_id: PROPERTY_ID, rate_plan_id: DOUBLE_BB_ID, date_from: '2026-11-01', date_to: '2026-11-20', rate: '111.00' },
    ],
  });

  // --- Test 9: Single Date Availability Update (batched, 1 call) ---
  results['Test 9'] = await run('Test 9: Single date availability (batched)', '/availability', {
    values: [
      { property_id: PROPERTY_ID, room_type_id: TWIN_ROOM_ID, date: '2026-11-21', availability: 7 },
      { property_id: PROPERTY_ID, room_type_id: DOUBLE_ROOM_ID, date: '2026-11-25', availability: 0 },
    ],
  });

  // --- Test 10: Multiple Date Availability Update (batched, 1 call) ---
  results['Test 10'] = await run('Test 10: Multiple date range availability (batched)', '/availability', {
    values: [
      { property_id: PROPERTY_ID, room_type_id: TWIN_ROOM_ID, date_from: '2026-11-10', date_to: '2026-11-16', availability: 3 },
      { property_id: PROPERTY_ID, room_type_id: DOUBLE_ROOM_ID, date_from: '2026-11-17', date_to: '2026-11-24', availability: 4 },
    ],
  });

  console.log('\n\n=== SUMMARY: Task IDs for the certification form ===');
  for (const [label, id] of Object.entries(results)) console.log(`${label}: ${id}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('FAILED:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
