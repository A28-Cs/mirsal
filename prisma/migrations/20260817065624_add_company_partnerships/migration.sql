-- CreateEnum
CREATE TYPE "CompanyPartnershipStatus" AS ENUM ('pending', 'approved', 'rejected', 'withdrawn', 'ended');

-- CreateTable
CREATE TABLE "company_partnerships" (
    "id" TEXT NOT NULL,
    "status" "CompanyPartnershipStatus" NOT NULL DEFAULT 'pending',
    "operatorCompanyId" TEXT NOT NULL,
    "executorCompanyId" TEXT NOT NULL,
    "executorType" "CompanyType" NOT NULL,
    "requestedById" TEXT NOT NULL,
    "respondedById" TEXT,
    "respondedAt" TIMESTAMP(3),
    "note" TEXT,
    "backfilled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_partnerships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_partnerships_operatorCompanyId_executorType_status_idx" ON "company_partnerships"("operatorCompanyId", "executorType", "status");

-- CreateIndex
CREATE INDEX "company_partnerships_executorCompanyId_status_idx" ON "company_partnerships"("executorCompanyId", "status");

-- AddForeignKey
ALTER TABLE "company_partnerships" ADD CONSTRAINT "company_partnerships_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_partnerships" ADD CONSTRAINT "company_partnerships_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
