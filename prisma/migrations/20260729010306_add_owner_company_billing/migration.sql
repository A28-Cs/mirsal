-- AlterEnum
ALTER TYPE "CompanyType" ADD VALUE 'owner';

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "ownerUserId" TEXT,
ADD COLUMN     "unitLimitOverride" INTEGER;

-- CreateIndex
CREATE INDEX "companies_ownerUserId_idx" ON "companies"("ownerUserId");
