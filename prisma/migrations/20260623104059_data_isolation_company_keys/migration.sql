-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "assigneeCompanyId" TEXT,
ADD COLUMN     "companyId" TEXT;

-- CreateIndex
CREATE INDEX "properties_companyId_idx" ON "properties"("companyId");

-- CreateIndex
CREATE INDEX "tasks_companyId_idx" ON "tasks"("companyId");

-- CreateIndex
CREATE INDEX "tasks_assigneeCompanyId_idx" ON "tasks"("assigneeCompanyId");
