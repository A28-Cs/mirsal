-- CreateEnum
CREATE TYPE "SyncDirection" AS ENUM ('import', 'export', 'both');

-- AlterTable: booking data fields
ALTER TABLE "bookings" ADD COLUMN "nightsCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "bookings" ADD COLUMN "guestsCount" INTEGER NOT NULL DEFAULT 1;

-- Backfill nightsCount from existing check-in/check-out ranges (whole days, min 1)
UPDATE "bookings"
SET "nightsCount" = GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("checkOut" - "checkIn")) / 86400)::int)
WHERE "checkOut" > "checkIn";

-- AlterTable: channel link outbound (bi-directional) sync tracking
ALTER TABLE "channel_links" ADD COLUMN "syncDirection" "SyncDirection" NOT NULL DEFAULT 'import';
ALTER TABLE "channel_links" ADD COLUMN "lastPushedAt" TIMESTAMP(3);
ALTER TABLE "channel_links" ADD COLUMN "lastPushStatus" "SyncStatus" NOT NULL DEFAULT 'never';
ALTER TABLE "channel_links" ADD COLUMN "lastPushMessage" TEXT;
ALTER TABLE "channel_links" ADD COLUMN "lastExportedCount" INTEGER;
