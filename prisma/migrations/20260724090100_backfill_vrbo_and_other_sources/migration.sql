-- Backfill bookings previously imported from vrbo / other channels.
--
-- Runs as its own migration because Postgres cannot use an enum value in the
-- same transaction that added it (see 20260724090000_booking_source_vrbo_and_other).
--
-- COLUMN NAMING: this table's columns are camelCase (created by Prisma with no
-- @map — see `bookings`/`channel_links` in schema.prisma), so every identifier
-- below is double-quoted. An earlier version of this migration used snake_case
-- (unit_id, external_uid, ...) copied from repository.ts's raw SQL, which does
-- not match the real schema and failed with "column does not exist" — see the
-- broader note filed against repository.ts.
--
-- A row is attributable when it was imported from a channel
-- ("externalUid" IS NOT NULL), currently sits on `manual`, and its unit has
-- EXACTLY ONE channel link among the two ambiguous platforms.
--
-- Where a unit carries BOTH a vrbo and an other link, the origin is genuinely
-- unrecoverable from the data. Those rows deliberately stay `manual`: that is
-- the pre-migration behaviour (never diffed for cancellation, so never falsely
-- cancelled), and guessing would risk cancelling a live booking.
--
-- Idempotent: re-running matches nothing, because the rows are no longer 'manual'.

UPDATE bookings b
   SET source = 'vrbo'
 WHERE b.source = 'manual'
   AND b."externalUid" IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM channel_links cl
      WHERE cl."unitId" = b."unitId" AND cl.platform = 'vrbo'
   )
   AND NOT EXISTS (
     SELECT 1 FROM channel_links cl
      WHERE cl."unitId" = b."unitId" AND cl.platform = 'other'
   );

UPDATE bookings b
   SET source = 'other'
 WHERE b.source = 'manual'
   AND b."externalUid" IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM channel_links cl
      WHERE cl."unitId" = b."unitId" AND cl.platform = 'other'
   )
   AND NOT EXISTS (
     SELECT 1 FROM channel_links cl
      WHERE cl."unitId" = b."unitId" AND cl.platform = 'vrbo'
   );
