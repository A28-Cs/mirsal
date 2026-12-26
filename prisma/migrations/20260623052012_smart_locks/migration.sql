-- CreateEnum
CREATE TYPE "LockProvider" AS ENUM ('ttlock', 'yale', 'nuki', 'igloohome', 'mock');

-- CreateEnum
CREATE TYPE "LockStatus" AS ENUM ('online', 'offline', 'low_battery');

-- CreateEnum
CREATE TYPE "AccessCodeType" AS ENUM ('guest', 'cleaning', 'maintenance', 'master');

-- CreateEnum
CREATE TYPE "AccessCodeStatus" AS ENUM ('active', 'scheduled', 'expired', 'revoked');

-- CreateEnum
CREATE TYPE "AccessEventType" AS ENUM ('unlock', 'lock', 'failed', 'code_added', 'code_revoked');

-- CreateTable
CREATE TABLE "smart_locks" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" "LockProvider" NOT NULL DEFAULT 'mock',
    "externalId" TEXT,
    "status" "LockStatus" NOT NULL DEFAULT 'online',
    "battery" INTEGER NOT NULL DEFAULT 100,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "unitId" TEXT NOT NULL,

    CONSTRAINT "smart_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "AccessCodeType" NOT NULL DEFAULT 'guest',
    "status" "AccessCodeStatus" NOT NULL DEFAULT 'active',
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lockId" TEXT NOT NULL,
    "bookingId" TEXT,
    "issuedTo" TEXT,

    CONSTRAINT "access_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_logs" (
    "id" TEXT NOT NULL,
    "event" "AccessEventType" NOT NULL,
    "actorName" TEXT,
    "codeUsed" TEXT,
    "note" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockId" TEXT NOT NULL,

    CONSTRAINT "access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "smart_locks_unitId_key" ON "smart_locks"("unitId");

-- CreateIndex
CREATE INDEX "access_codes_lockId_idx" ON "access_codes"("lockId");

-- CreateIndex
CREATE INDEX "access_codes_bookingId_idx" ON "access_codes"("bookingId");

-- CreateIndex
CREATE INDEX "access_codes_status_idx" ON "access_codes"("status");

-- CreateIndex
CREATE INDEX "access_logs_lockId_idx" ON "access_logs"("lockId");

-- CreateIndex
CREATE INDEX "access_logs_at_idx" ON "access_logs"("at");

-- AddForeignKey
ALTER TABLE "smart_locks" ADD CONSTRAINT "smart_locks_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_lockId_fkey" FOREIGN KEY ("lockId") REFERENCES "smart_locks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_logs" ADD CONSTRAINT "access_logs_lockId_fkey" FOREIGN KEY ("lockId") REFERENCES "smart_locks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
