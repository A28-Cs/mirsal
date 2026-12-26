-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "relatedTaskId" TEXT;

-- CreateIndex
CREATE INDEX "tasks_relatedTaskId_idx" ON "tasks"("relatedTaskId");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_relatedTaskId_fkey" FOREIGN KEY ("relatedTaskId") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
