-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'contract_expiring';
ALTER TYPE "NotificationType" ADD VALUE 'contract_expired';

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "bodyText" TEXT,
ADD COLUMN     "lastExpiryNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "linkedCompanyId" TEXT,
ADD COLUMN     "propertyId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'upload',
ADD COLUMN     "templateId" TEXT,
ALTER COLUMN "fileData" DROP NOT NULL,
ALTER COLUMN "fileName" DROP NOT NULL;

-- CreateTable
CREATE TABLE "contract_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "descr" TEXT,
    "body" TEXT NOT NULL,
    "fields" TEXT NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "companyId" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_templates_companyId_idx" ON "contract_templates"("companyId");

-- CreateIndex
CREATE INDEX "contracts_propertyId_idx" ON "contracts"("propertyId");

-- CreateIndex
CREATE INDEX "contracts_linkedCompanyId_idx" ON "contracts"("linkedCompanyId");

-- CreateIndex
CREATE INDEX "contracts_archivedAt_idx" ON "contracts"("archivedAt");

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "contract_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
