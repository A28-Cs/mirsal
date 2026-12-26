-- CreateEnum
CREATE TYPE "ChannexSyncKind" AS ENUM ('availability', 'rate');

-- CreateEnum
CREATE TYPE "ChannexSyncStatus" AS ENUM ('pending', 'processing', 'done', 'failed');

-- CreateTable
CREATE TABLE "channex_room_mappings" (
    "id" TEXT NOT NULL,
    "channexPropertyId" TEXT NOT NULL,
    "channexRoomTypeId" TEXT NOT NULL,
    "channexRatePlanId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "unitId" TEXT NOT NULL,

    CONSTRAINT "channex_room_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channex_sync_tasks" (
    "id" TEXT NOT NULL,
    "kind" "ChannexSyncKind" NOT NULL,
    "status" "ChannexSyncStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "channexTaskId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "unitId" TEXT NOT NULL,

    CONSTRAINT "channex_sync_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "channex_room_mappings_unitId_key" ON "channex_room_mappings"("unitId");

-- CreateIndex
CREATE INDEX "channex_sync_tasks_status_nextAttemptAt_idx" ON "channex_sync_tasks"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "channex_sync_tasks_unitId_idx" ON "channex_sync_tasks"("unitId");

-- AddForeignKey
ALTER TABLE "channex_room_mappings" ADD CONSTRAINT "channex_room_mappings_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channex_sync_tasks" ADD CONSTRAINT "channex_sync_tasks_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;
