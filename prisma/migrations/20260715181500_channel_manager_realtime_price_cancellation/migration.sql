-- Channel Manager upgrade: real-time API (Almosafer), price sync, cancellation engine.

-- 1) New enum values (Postgres: ALTER TYPE ... ADD VALUE, idempotent-safe via IF NOT EXISTS)
ALTER TYPE "ChannelPlatform" ADD VALUE IF NOT EXISTS 'almosafer';
ALTER TYPE "BookingSource"   ADD VALUE IF NOT EXISTS 'almosafer';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'booking_cancelled';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'channel_booking_new';

-- 2) channel_links: price-sync + webhook/API columns
ALTER TABLE "channel_links"
  ADD COLUMN IF NOT EXISTS "priceSyncEnabled"  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lastPushedRate"    INTEGER,
  ADD COLUMN IF NOT EXISTS "lastRateSyncedAt"  TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "webhookSecret"     TEXT,
  ADD COLUMN IF NOT EXISTS "externalListingId" TEXT;

-- 3) bookings: external identity + cancellation bookkeeping
ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "externalUid"  TEXT,
  ADD COLUMN IF NOT EXISTS "cancelReason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledAt"  TIMESTAMP(3);

-- 4) Unique (unitId, externalUid) so channel imports are idempotent.
--    NULLs are allowed & non-conflicting in Postgres, so manual bookings are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_unitId_externalUid_key"
  ON "bookings" ("unitId", "externalUid");
