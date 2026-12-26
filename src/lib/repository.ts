// VIORA — data repository (PostgreSQL row <-> domain type mappers)
//
// Centralises SQL row shapes and converts them to the app's domain types
// (src/types). Used by the server-data seam and the API routes.

import { query, queryOne } from '@/lib/db';
import { Booking, Unit, Property, ChannelLink } from '@/types';

// ---- Row shapes ----
//
// NOTE ON NAMING: the tables were created by Prisma from a schema with NO
// @map()/@@map() on individual fields, so the physical Postgres columns are
// the exact camelCase field names ("unitId", "checkIn", "externalUid", ...),
// not snake_case. Every raw SQL string below must double-quote them —
// unquoted identifiers fold to lowercase in Postgres, so an unquoted
// `unit_id` resolves to a column that has never existed and throws "column
// does not exist" the moment it runs against a real database.
//
// This file previously assumed snake_case throughout (confirmed against
// information_schema.columns on 2026-07-24: every affected query would fail
// at runtime). Row interfaces below intentionally mirror the ACTUAL camelCase
// column names so `SELECT *` and the mappers stay in sync by construction.
interface BookingRow {
  id: string;
  unitId: string;
  propertyId: string | null;
  ownerId: string | null;
  operatorId: string | null;
  guestName: string;
  guestPhone: string;
  guestEmail: string | null;
  source: Booking['source'];
  status: Booking['status'];
  checkIn: Date | string;
  checkOut: Date | string;
  totalAmount: string | number;
  commission: string | number;
  nightsCount: number | null;
  guestsCount: number | null;
  notes: string | null;
  smartLockCode: string | null;
  externalUid: string | null;
  cancelReason: string | null;
  cancelledAt: Date | string | null;
  createdAt: Date | string;
}

interface UnitRow {
  id: string;
  propertyId: string;
  unitNumber: string;
  floor: number;
  bedrooms: number;
  bathrooms: number;
  status: Unit['status'];
  smartLockId: string | null;
  pricePerNight: string | number;
  images: string[] | null;
}

interface PropertyRow {
  id: string;
  name: string;
  nameAr: string;
  address: string;
  city: string;
  type: Property['type'];
  ownerId: string | null;
  operatorId: string | null;
  totalUnits: number;
  createdAt: Date | string;
}

interface ChannelLinkRow {
  id: string;
  platform: ChannelLink['platform'];
  icalUrl: string;
  enabled: boolean;
  lastSyncedAt: Date | string | null;
  lastSyncStatus: NonNullable<ChannelLink['lastSyncStatus']>;
  lastSyncMessage: string | null;
  lastImportedCount: number;
  syncDirection: NonNullable<ChannelLink['syncDirection']>;
  lastPushedAt: Date | string | null;
  lastPushStatus: NonNullable<ChannelLink['lastPushStatus']>;
  lastPushMessage: string | null;
  lastExportedCount: number | null;
}

// ---- Helpers ----
/**
 * Format a check-in/check-out column as YYYY-MM-DD.
 *
 * TIMEZONE CORRECTNESS — do not "simplify" this back to `toISOString()`.
 * These columns are `timestamp without time zone` (not DATE), and node-postgres
 * materialises such values in the process's LOCAL zone: a stored
 * `2031-01-11 00:00:00` arrives as a Date whose local wall-clock reads
 * 2031-01-11 00:00, i.e. 2031-01-10T21:00:00Z on a UTC+3 machine. Calling
 * `.toISOString()` then yields "2031-01-10" — every booking date shifts one day
 * earlier for anyone east of UTC, corrupting conflict checks, the iCal export
 * and the nights count.
 *
 * Reading the local getters recovers the stored wall-clock date exactly, in any
 * zone. (The Prisma path in lib/data/mappers.ts is unaffected: Prisma decodes
 * the same column type as UTC, so `toISOString()` is correct there.)
 */
export function toDateStr(v: Date | string): string {
  if (typeof v === 'string') return v.slice(0, 10);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
}

function num(v: string | number): number {
  return typeof v === 'number' ? v : parseFloat(v);
}

// ---- Mappers ----
function mapBooking(r: BookingRow): Booking {
  return {
    id: r.id,
    unitId: r.unitId,
    propertyId: r.propertyId ?? '',
    ownerId: r.ownerId ?? '',
    operatorId: r.operatorId ?? '',
    guestName: r.guestName,
    guestPhone: r.guestPhone,
    guestEmail: r.guestEmail ?? undefined,
    source: r.source,
    status: r.status,
    checkIn: toDateStr(r.checkIn),
    checkOut: toDateStr(r.checkOut),
    totalAmount: num(r.totalAmount),
    commission: num(r.commission),
    nightsCount: r.nightsCount ?? undefined,
    guestsCount: r.guestsCount ?? undefined,
    notes: r.notes ?? undefined,
    smartLockCode: r.smartLockCode ?? undefined,
    externalUid: r.externalUid ?? undefined,
    cancelReason: r.cancelReason ?? undefined,
    cancelledAt: r.cancelledAt ? toDateStr(r.cancelledAt) : undefined,
    createdAt: toDateStr(r.createdAt),
  };
}

function mapUnit(r: UnitRow): Unit {
  return {
    id: r.id,
    propertyId: r.propertyId,
    unitNumber: r.unitNumber,
    floor: r.floor,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    status: r.status,
    smartLockId: r.smartLockId ?? undefined,
    pricePerNight: num(r.pricePerNight),
    images: r.images ?? [],
  };
}

function mapProperty(r: PropertyRow): Property {
  return {
    id: r.id,
    name: r.name,
    nameAr: r.nameAr,
    address: r.address,
    city: r.city,
    type: r.type,
    ownerId: r.ownerId ?? '',
    operatorId: r.operatorId ?? undefined,
    totalUnits: r.totalUnits,
    createdAt: toDateStr(r.createdAt),
  };
}

function mapChannelLink(r: ChannelLinkRow): ChannelLink {
  return {
    id: r.id,
    platform: r.platform,
    icalUrl: r.icalUrl,
    enabled: r.enabled,
    lastSyncedAt: r.lastSyncedAt ? new Date(r.lastSyncedAt).toISOString() : undefined,
    lastSyncStatus: r.lastSyncStatus,
    lastSyncMessage: r.lastSyncMessage ?? undefined,
    lastImportedCount: r.lastImportedCount,
    syncDirection: r.syncDirection,
    lastPushedAt: r.lastPushedAt ? new Date(r.lastPushedAt).toISOString() : undefined,
    lastPushStatus: r.lastPushStatus,
    lastPushMessage: r.lastPushMessage ?? undefined,
    lastExportedCount: r.lastExportedCount ?? undefined,
  };
}

// ---- Queries ----
export async function dbGetBookingsForUnit(unitId: string): Promise<Booking[]> {
  const rows = await query<BookingRow>(
    `SELECT * FROM bookings WHERE "unitId" = $1 ORDER BY "checkIn" ASC`,
    [unitId],
  );
  return rows.map(mapBooking);
}

export async function dbGetUnit(unitId: string): Promise<Unit | null> {
  const r = await queryOne<UnitRow>(`SELECT * FROM units WHERE id = $1`, [unitId]);
  return r ? mapUnit(r) : null;
}

export async function dbGetProperty(propertyId: string): Promise<Property | null> {
  const r = await queryOne<PropertyRow>(`SELECT * FROM properties WHERE id = $1`, [
    propertyId,
  ]);
  return r ? mapProperty(r) : null;
}

export async function dbUnitExists(unitId: string): Promise<boolean> {
  const r = await queryOne<{ exists: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM units WHERE id = $1) AS exists`,
    [unitId],
  );
  return !!r?.exists;
}

export async function dbGetChannelLinksForUnit(unitId: string): Promise<ChannelLink[]> {
  const rows = await query<ChannelLinkRow>(
    `SELECT * FROM channel_links WHERE "unitId" = $1 ORDER BY platform`,
    [unitId],
  );
  return rows.map(mapChannelLink);
}

/**
 * Upsert imported channel bookings idempotently using (unitId, externalUid).
 * Returns how many rows were inserted (new) vs skipped (already present).
 * The caller is responsible for conflict checking against manual bookings.
 */
export interface ImportRow {
  unitId: string;
  externalUid: string;
  guestName: string;
  source: Booking['source'];
  checkIn: string;
  checkOut: string;
}

export async function dbImportBookings(
  rows: ImportRow[],
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  for (const row of rows) {
    const id = `ext-${row.source}-${row.externalUid}`;
    const res = await query<{ id: string }>(
      `INSERT INTO bookings
         (id, "unitId", "propertyId", "ownerId", "operatorId", "guestName",
          "guestPhone", source, status, "checkIn", "checkOut",
          "totalAmount", commission, "externalUid", "updatedAt")
       SELECT $1, $2, u."propertyId", p."ownerId", p."operatorId", $3,
              '', $4, 'confirmed', $5, $6,
              0, 0, $7, NOW()
         FROM units u
         JOIN properties p ON p.id = u."propertyId"
        WHERE u.id = $2
       ON CONFLICT ("unitId", "externalUid") WHERE "externalUid" IS NOT NULL
         DO NOTHING
       RETURNING id`,
      [id, row.unitId, row.guestName, row.source, row.checkIn, row.checkOut, row.externalUid],
    );
    if (res.length > 0) imported += 1;
    else skipped += 1;
  }
  return { imported, skipped };
}

/** Record the outcome of a channel sync on the channel_links row. */
export async function dbUpdateChannelSyncStatus(
  linkId: string,
  status: NonNullable<ChannelLink['lastSyncStatus']>,
  message: string,
  importedCount: number,
): Promise<void> {
  await query(
    `UPDATE channel_links
        SET "lastSyncedAt" = NOW(),
            "lastSyncStatus" = $2,
            "lastSyncMessage" = $3,
            "lastImportedCount" = $4
      WHERE id = $1`,
    [linkId, status, message, importedCount],
  );
}

/**
 * Enabled channel links that VIORA should PULL from, for the inbound cron
 * sweep. Mirrors dbGetPushableChannelLinks: only directions that actually
 * include an inbound leg ('import' / 'both') qualify — an export-only link
 * publishes our availability and must never be read back in.
 */
export async function dbGetAllEnabledChannelLinks(): Promise<
  Array<{ id: string; unitId: string; platform: ChannelLink['platform']; icalUrl: string }>
> {
  const rows = await query<{
    id: string;
    unitId: string;
    platform: ChannelLink['platform'];
    icalUrl: string;
  }>(
    `SELECT id, "unitId", platform, "icalUrl"
       FROM channel_links
      WHERE enabled = TRUE AND "syncDirection" IN ('import', 'both')`,
  );
  return rows.map((r) => ({
    id: r.id,
    unitId: r.unitId,
    platform: r.platform,
    icalUrl: r.icalUrl,
  }));
}

/**
 * Apply an upstream date change to a booking VIORA imported from a channel.
 * Guarded by externalUid so a stale plan can never rewrite a manual booking.
 * Returns true when a row was actually updated.
 */
export async function dbUpdateImportedBookingDates(
  bookingId: string,
  externalUid: string,
  checkIn: string,
  checkOut: string,
): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `UPDATE bookings
        SET "checkIn" = $3, "checkOut" = $4, "updatedAt" = NOW()
      WHERE id = $1 AND "externalUid" = $2
      RETURNING id`,
    [bookingId, externalUid, checkIn, checkOut],
  );
  return rows.length > 0;
}

/** Record the outcome of an OUTBOUND push (bi-directional export half). */
export async function dbUpdateChannelPushStatus(
  linkId: string,
  status: NonNullable<ChannelLink['lastPushStatus']>,
  message: string,
  exportedCount: number,
): Promise<void> {
  await query(
    `UPDATE channel_links
        SET "lastPushedAt" = NOW(),
            "lastPushStatus" = $2,
            "lastPushMessage" = $3,
            "lastExportedCount" = $4
      WHERE id = $1`,
    [linkId, status, message, exportedCount],
  );
}

/** Record a successful RATE push (Price Sync) on the channel_links row. */
export async function dbUpdateChannelRateStatus(
  linkId: string,
  ratePerNight: number,
): Promise<void> {
  await query(
    `UPDATE channel_links
        SET "lastPushedRate" = $2,
            "lastRateSyncedAt" = NOW()
      WHERE id = $1`,
    [linkId, ratePerNight],
  );
}

/** Set a channel link's sync direction (import / export / both). */
export async function dbSetChannelSyncDirection(
  linkId: string,
  direction: NonNullable<ChannelLink['syncDirection']>,
): Promise<void> {
  await query(`UPDATE channel_links SET "syncDirection" = $2 WHERE id = $1`, [
    linkId,
    direction,
  ]);
}

/**
 * Enabled channel links whose direction includes an outbound push
 * (export or both) — used by the outbound cron sweep. Also returns the
 * optional publish endpoint URL the feed should be delivered to.
 */
export async function dbGetPushableChannelLinks(): Promise<
  Array<{
    id: string;
    unitId: string;
    platform: ChannelLink['platform'];
    syncDirection: NonNullable<ChannelLink['syncDirection']>;
  }>
> {
  const rows = await query<{
    id: string;
    unitId: string;
    platform: ChannelLink['platform'];
    syncDirection: NonNullable<ChannelLink['syncDirection']>;
  }>(
    `SELECT id, "unitId", platform, "syncDirection"
       FROM channel_links
      WHERE enabled = TRUE AND "syncDirection" IN ('export', 'both')`,
  );
  return rows.map((r) => ({
    id: r.id,
    unitId: r.unitId,
    platform: r.platform,
    syncDirection: r.syncDirection,
  }));
}

/** Fetch a single channel link (with its unit) by id, or null. */
export async function dbGetChannelLink(
  linkId: string,
): Promise<{ id: string; unitId: string; platform: ChannelLink['platform'] } | null> {
  const r = await queryOne<{
    id: string;
    unitId: string;
    platform: ChannelLink['platform'];
  }>(`SELECT id, "unitId", platform FROM channel_links WHERE id = $1`, [linkId]);
  return r ? { id: r.id, unitId: r.unitId, platform: r.platform } : null;
}
