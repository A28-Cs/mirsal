-- Add owner link, validity window and lifecycle status to contracts archive.
ALTER TABLE "contracts" ADD COLUMN "ownerId" TEXT;
ALTER TABLE "contracts" ADD COLUMN "startDate" TIMESTAMP(3);
ALTER TABLE "contracts" ADD COLUMN "endDate" TIMESTAMP(3);
ALTER TABLE "contracts" ADD COLUMN "status" TEXT;

-- CreateIndex
CREATE INDEX "contracts_ownerId_idx" ON "contracts"("ownerId");
