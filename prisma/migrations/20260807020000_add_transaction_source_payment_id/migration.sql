-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "sourcePaymentId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "transactions_sourcePaymentId_key" ON "transactions"("sourcePaymentId");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_sourcePaymentId_fkey" FOREIGN KEY ("sourcePaymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
