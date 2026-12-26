-- AlterEnum
ALTER TYPE "PaymentType" ADD VALUE 'subscription';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "companyId" TEXT;

-- CreateIndex
CREATE INDEX "payments_companyId_idx" ON "payments"("companyId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
