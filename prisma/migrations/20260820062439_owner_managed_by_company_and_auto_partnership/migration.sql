-- AlterTable
ALTER TABLE "company_partnerships" ADD COLUMN     "autoCreated" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "managedByCompanyId" TEXT;

-- CreateIndex
CREATE INDEX "users_companyId_idx" ON "users"("companyId");

-- CreateIndex
CREATE INDEX "users_managedByCompanyId_idx" ON "users"("managedByCompanyId");
