/**
 * VIORA — date-decoding auditor.
 *
 * Writes a known wall-clock date through every date-bearing column, reads it
 * back through BOTH data paths, and asserts the value survives unchanged.
 *
 * WHY THIS EXISTS: check-in/check-out are `timestamp without time zone`.
 * node-postgres materialises those in the process's LOCAL zone, while Prisma
 * decodes them as UTC. The shared `.toISOString().slice(0,10)` idiom is
 * therefore correct for Prisma and WRONG for pg — east of UTC every booking
 * date came back one day early, corrupting conflict checks, the iCal export
 * and the nights count. This proves both paths now agree with what is stored.
 *
 * Run: npx tsx --env-file=.env scripts/audit-dates.ts
 */
import { query } from '../src/lib/db';
import { prisma } from '../src/lib/prisma';
import { dbGetBookingsForUnit } from '../src/lib/repository';
import { mapBooking } from '../src/lib/data/mappers';
import { computeNights, rangesOverlap } from '../src/lib/availability';
import { generateUnitICal, parseICal } from '../src/lib/ical';

const CI = '2031-01-05';
const CO = '2031-01-11';

async function main() {
  const off = new Date().getTimezoneOffset();
  console.log(`host timezone offset = ${off} min (${off < 0 ? 'east' : 'west'} of UTC)`);
  if (off === 0) {
    console.log('NOTE: host is UTC, so the original bug would NOT reproduce here.');
  }

  const cols = await query<{ table_name: string; column_name: string; data_type: string }>(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema='public' AND data_type LIKE 'timestamp%'
      ORDER BY table_name, column_name`);
  const withZone = cols.filter((c) => c.data_type === 'timestamp with time zone');
  console.log(`\n${cols.length} timestamp columns; ${withZone.length} are timezone-aware`);
  console.log(`(all ${cols.length - withZone.length} others are "without time zone" — the trap)\n`);

  const unit = await query<{ id: string }>(`SELECT id FROM units LIMIT 1`);
  const p = await query<{ id: string; ownerId: string; operatorId: string }>(
    `SELECT p.id, p."ownerId", p."operatorId" FROM properties p
      JOIN units u ON u."propertyId" = p.id WHERE u.id = $1`, [unit[0].id]);
  const uid = `dateaudit-${Date.now()}`;

  await query(
    `INSERT INTO bookings (id,"unitId","propertyId","ownerId","operatorId","guestName",
      "guestPhone",source,status,"checkIn","checkOut","totalAmount",commission,
      "nightsCount","externalUid","updatedAt")
     VALUES ($1,$2,$3,$4,$5,'DATE AUDIT','', 'vrbo','confirmed',$6,$7,0,0,6,$8,NOW())`,
    [uid, unit[0].id, p[0].id, p[0].ownerId, p[0].operatorId, CI, CO, uid]);

  const fail: string[] = [];
  try {
    const stored = await query<{ ci: string; co: string }>(
      `SELECT "checkIn"::text ci, "checkOut"::text co FROM bookings WHERE "externalUid"=$1`, [uid]);
    console.log(`stored in postgres : ${stored[0].ci}  ->  ${stored[0].co}`);

    const pg = (await dbGetBookingsForUnit(unit[0].id)).find((b) => b.externalUid === uid);
    console.log(`repository.ts (pg) : ${pg?.checkIn}  ->  ${pg?.checkOut}`);
    if (pg?.checkIn !== CI || pg?.checkOut !== CO) fail.push('pg path date mismatch');

    const prow = await prisma.booking.findFirst({ where: { externalUid: uid } });
    const pr = prow ? mapBooking(prow) : null;
    console.log(`mappers.ts (prisma): ${pr?.checkIn}  ->  ${pr?.checkOut}`);
    if (pr?.checkIn !== CI || pr?.checkOut !== CO) fail.push('prisma path date mismatch');

    // Downstream consumers must agree too.
    const nights = computeNights(pg!.checkIn, pg!.checkOut);
    console.log(`\ncomputeNights      : ${nights} (expected 6)`);
    if (nights !== 6) fail.push(`nights=${nights}, expected 6`);

    // generateUnitICal emits `${booking.id}@viora` as the VEVENT UID.
    const ics = generateUnitICal('audit', unit[0].id, [pg!]);
    const ev = parseICal(ics).find((e) => e.uid === `${uid}@viora`);
    console.log(`iCal export        : ${ev?.start}  ->  ${ev?.end}`);
    if (ev?.start !== CI || ev?.end !== CO) fail.push('iCal export date mismatch');

    const clash = rangesOverlap(pg!.checkIn, pg!.checkOut, '2031-01-10', '2031-01-12');
    const free = rangesOverlap(pg!.checkIn, pg!.checkOut, '2031-01-11', '2031-01-13');
    console.log(`conflict (night 10): ${clash} (expected true)`);
    console.log(`back-to-back (11)  : ${free} (expected false)`);
    if (!clash) fail.push('failed to detect a real overlap');
    if (free) fail.push('false overlap on back-to-back stay');
  } finally {
    await query(`DELETE FROM bookings WHERE "externalUid"=$1`, [uid]);
  }

  console.log('');
  if (fail.length === 0) {
    console.log('✅ DATES SURVIVE INTACT through both paths and every downstream consumer.');
    process.exit(0);
  }
  for (const f of fail) console.log(`❌ ${f}`);
  process.exit(1);
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
