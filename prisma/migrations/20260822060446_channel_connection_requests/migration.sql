-- CreateEnum
CREATE TYPE "ChannelRequestStatus" AS ENUM ('pending', 'awaiting_link', 'link_sent', 'in_progress', 'connected', 'failed', 'rejected', 'cancelled');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'channel_request_submitted';
ALTER TYPE "NotificationType" ADD VALUE 'channel_request_link_ready';
ALTER TYPE "NotificationType" ADD VALUE 'channel_request_connected';
ALTER TYPE "NotificationType" ADD VALUE 'channel_request_rejected';

-- CreateTable
CREATE TABLE "channel_connection_requests" (
    "id" TEXT NOT NULL,
    "status" "ChannelRequestStatus" NOT NULL DEFAULT 'pending',
    "channelCode" TEXT NOT NULL,
    "channelTitle" TEXT NOT NULL,
    "oauth" BOOLEAN NOT NULL DEFAULT false,
    "settings" JSONB NOT NULL,
    "secretKeys" TEXT[],
    "channexChannelId" TEXT,
    "authUrl" TEXT,
    "authUrlExpiresAt" TIMESTAMP(3),
    "authToken" TEXT,
    "adminNote" TEXT,
    "error" TEXT,
    "propertyId" TEXT NOT NULL,
    "companyId" TEXT,
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_connection_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "channel_connection_requests_authToken_key" ON "channel_connection_requests"("authToken");

-- CreateIndex
CREATE INDEX "channel_connection_requests_status_createdAt_idx" ON "channel_connection_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "channel_connection_requests_companyId_idx" ON "channel_connection_requests"("companyId");

-- CreateIndex
CREATE INDEX "channel_connection_requests_propertyId_channelCode_idx" ON "channel_connection_requests"("propertyId", "channelCode");

-- AddForeignKey
ALTER TABLE "channel_connection_requests" ADD CONSTRAINT "channel_connection_requests_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_connection_requests" ADD CONSTRAINT "channel_connection_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_connection_requests" ADD CONSTRAINT "channel_connection_requests_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
