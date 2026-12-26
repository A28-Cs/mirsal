-- Give `vrbo` and `other` their own BookingSource.
--
-- WHY: the channel cancellation diff decides "which bookings belong to this
-- feed" by matching `source`. Both platforms previously collapsed onto
-- `manual`, so on a unit carrying a vrbo link AND an other link, syncing
-- either one saw the other's bookings as missing from its feed and cancelled
-- them — releasing paid nights and standing down the cleaning crew.
--
-- This migration ONLY widens the enum. Postgres forbids using a new enum value
-- in the same transaction that added it, so the backfill of existing rows is a
-- separate migration (20260724090100_backfill_vrbo_and_other_sources).

ALTER TYPE "BookingSource" ADD VALUE IF NOT EXISTS 'vrbo';
ALTER TYPE "BookingSource" ADD VALUE IF NOT EXISTS 'other';
