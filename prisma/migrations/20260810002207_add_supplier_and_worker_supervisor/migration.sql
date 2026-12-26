-- AlterEnum
ALTER TYPE "CompanyType" ADD VALUE 'supplier';

-- AlterEnum
ALTER TYPE "PlanAudience" ADD VALUE 'supplier';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "supervisorId" TEXT;

-- CreateIndex
CREATE INDEX "users_supervisorId_idx" ON "users"("supervisorId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
