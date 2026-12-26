/**
 * VIORA — mapper completeness auditor.
 *
 * Feeds every Prisma->domain mapper a row where EVERY scalar column is
 * populated, then reports which columns the mapper silently drops.
 *
 * WHY THIS EXISTS: `mapBooking` in repository.ts never copied `externalUid`.
 * Nothing threw — the field was simply `undefined` forever, so the channel
 * cancellation engine (which filters on `b.externalUid`) could never match a
 * single imported booking. A dropped field is invisible to the type system
 * because every domain field of interest is optional.
 *
 * A drop is not automatically a bug — plenty of columns are deliberately not
 * surfaced. This prints them so a human can confirm each omission is intended.
 *
 * Run: npx tsx --env-file=.env scripts/audit-mappers.ts
 */
import { query } from '../src/lib/db';
import * as M from '../src/lib/data/mappers';

/** Domain fields we KNOW are intentionally absent, with the reason. */
const INTENTIONAL: Record<string, Record<string, string>> = {
  booking: {
    updatedAt: 'housekeeping timestamp, not part of the domain model',
  },
  unit: {
    createdAt: 'not surfaced in the Unit domain type',
    updatedAt: 'housekeeping timestamp',
    accessInstructions: 'surfaced separately by the unit-detail route',
    defaultCheckIn: 'surfaced separately by unit-options',
    defaultCheckOut: 'surfaced separately by unit-options',
  },
  property: {
    updatedAt: 'housekeeping timestamp',
    companyId: 'tenant key, enforced server-side; not exposed to the client',
    images: 'surfaced separately by property-media',
  },
};

interface Report {
  model: string;
  mapper: string;
  dropped: string[];
  ok: boolean;
}

/** Build a fully-populated fake row from the live column list. */
async function fakeRow(table: string): Promise<Record<string, unknown>> {
  const cols = await query<{ column_name: string; data_type: string; udt_name: string }>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1`, [table]);
  const row: Record<string, unknown> = {};
  for (const c of cols) {
    const n = c.column_name;
    switch (c.data_type) {
      case 'integer': case 'bigint': case 'numeric': case 'double precision':
        row[n] = 42; break;
      case 'boolean': row[n] = true; break;
      case 'timestamp without time zone': case 'timestamp with time zone': case 'date':
        row[n] = new Date(2031, 0, 11); break;
      case 'ARRAY': row[n] = ['x']; break;
      case 'USER-DEFINED': row[n] = null; break; // enum — filled by caller
      default: row[n] = `V_${n}`;
    }
  }
  return row;
}

/** Which populated columns does the mapper fail to carry into its output? */
function droppedFields(
  row: Record<string, unknown>,
  mapped: Record<string, unknown>,
): string[] {
  const outValues = new Set(
    Object.values(mapped)
      .filter((v) => v !== undefined && v !== null)
      .map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v))),
  );
  const outKeys = new Set(Object.keys(mapped));
  const dropped: string[] = [];

  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) continue;
    if (outKeys.has(k) && mapped[k] !== undefined && mapped[k] !== null) continue;
    const needle = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    // Present under a different name (e.g. name_ar -> nameAr) still counts as carried.
    if (outValues.has(needle)) continue;
    // Date reformatting: a Date may surface as YYYY-MM-DD.
    if (v instanceof Date) {
      const ymd = `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
      if (outValues.has(ymd)) continue;
    }
    dropped.push(k);
  }
  return dropped;
}

async function main() {
  const reports: Report[] = [];

  // ---- Booking ----
  {
    const row = await fakeRow('bookings');
    row.source = 'airbnb'; row.status = 'confirmed';
    const mapped = M.mapBooking(row as never) as unknown as Record<string, unknown>;
    const dropped = droppedFields(row, mapped).filter((f) => !INTENTIONAL.booking?.[f]);
    reports.push({ model: 'bookings', mapper: 'mapBooking', dropped, ok: dropped.length === 0 });
  }

  // ---- Unit ----
  {
    const row = await fakeRow('units');
    row.status = 'available';
    const mapped = M.mapUnit(row as never) as unknown as Record<string, unknown>;
    const dropped = droppedFields(row, mapped).filter((f) => !INTENTIONAL.unit?.[f]);
    reports.push({ model: 'units', mapper: 'mapUnit', dropped, ok: dropped.length === 0 });
  }

  // ---- Property ----
  {
    const row = await fakeRow('properties');
    row.type = 'apartment';
    const mapped = M.mapProperty(row as never) as unknown as Record<string, unknown>;
    const dropped = droppedFields(row, mapped).filter((f) => !INTENTIONAL.property?.[f]);
    reports.push({ model: 'properties', mapper: 'mapProperty', dropped, ok: dropped.length === 0 });
  }

  // ---- Report ----
  let bad = 0;
  for (const r of reports) {
    const mark = r.ok ? '✅' : '⚠️ ';
    console.log(`${mark} ${r.mapper.padEnd(14)} (${r.model})`);
    if (!r.ok) {
      bad++;
      for (const f of r.dropped) console.log(`      drops: ${f}`);
    }
  }
  console.log('');
  if (bad === 0) {
    console.log('✅ every populated column is carried through (or documented as intentional).');
    process.exit(0);
  }
  console.log(`⚠️  ${bad} mapper(s) drop undocumented fields — confirm each is intended.`);
  process.exit(1);
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
