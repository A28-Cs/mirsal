-- Flexible task scheduling (time window + recurrence) and custom categories.
--
-- The `type` column is converted from the TaskType enum to TEXT IN PLACE using
-- an explicit cast so existing task rows keep their category values (no data
-- loss). New nullable columns are added for the optional time window and the
-- JSON recurrence config, and a TaskCategory table stores admin-defined custom
-- categories.

-- AlterTable: add the flexible-scheduling columns.
ALTER TABLE "tasks" ADD COLUMN     "endTime" TIMESTAMP(3),
ADD COLUMN     "recurrence" JSONB,
ADD COLUMN     "startTime" TIMESTAMP(3);

-- Convert `type` from the TaskType enum to TEXT without dropping data.
ALTER TABLE "tasks" ALTER COLUMN "type" TYPE TEXT USING ("type"::text);

-- The enum is no longer referenced by any column; drop it.
DROP TYPE "TaskType";

-- CreateTable
CREATE TABLE "task_categories" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'slate',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "task_categories_key_key" ON "task_categories"("key");

-- NOTE: index "tasks_type_idx" already exists (created in the init migration),
-- so it is intentionally not re-created here.
