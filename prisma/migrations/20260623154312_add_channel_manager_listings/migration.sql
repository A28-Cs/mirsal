-- CreateEnum
CREATE TYPE "ListingStatus" AS ENUM ('draft', 'pending', 'published', 'paused', 'error');

-- CreateTable
CREATE TABLE "channel_manager_listings" (
    "id" TEXT NOT NULL,
    "platform" "ChannelPlatform" NOT NULL,
    "status" "ListingStatus" NOT NULL DEFAULT 'draft',
    "externalId" TEXT,
    "externalUrl" TEXT,
    "rate" INTEGER,
    "lastPushedAt" TIMESTAMP(3),
    "lastPushStatus" "SyncStatus" NOT NULL DEFAULT 'never',
    "lastPushMessage" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'mock',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "unitId" TEXT NOT NULL,

    CONSTRAINT "channel_manager_listings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_manager_listings_unitId_idx" ON "channel_manager_listings"("unitId");

-- CreateIndex
CREATE INDEX "channel_manager_listings_status_idx" ON "channel_manager_listings"("status");

-- CreateIndex
CREATE UNIQUE INDEX "channel_manager_listings_unitId_platform_key" ON "channel_manager_listings"("unitId", "platform");

-- AddForeignKey
ALTER TABLE "channel_manager_listings" ADD CONSTRAINT "channel_manager_listings_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;
