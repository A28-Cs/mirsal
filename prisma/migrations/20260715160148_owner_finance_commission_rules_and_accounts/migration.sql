-- CreateEnum
CREATE TYPE "CommissionBasis" AS ENUM ('percentage', 'flat');

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "basis" "CommissionBasis" NOT NULL DEFAULT 'percentage',
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "flatAmount" INTEGER NOT NULL DEFAULT 0,
    "ownerId" TEXT,
    "propertyId" TEXT,
    "source" "BookingSource",
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_accounts" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "grossAmount" INTEGER NOT NULL DEFAULT 0,
    "commission" INTEGER NOT NULL DEFAULT 0,
    "expenses" INTEGER NOT NULL DEFAULT 0,
    "netPayable" INTEGER NOT NULL DEFAULT 0,
    "ruleId" TEXT,
    "paidOut" BOOLEAN NOT NULL DEFAULT false,
    "paidAt" TIMESTAMP(3),
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "owner_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "commission_rules_ownerId_idx" ON "commission_rules"("ownerId");

-- CreateIndex
CREATE INDEX "commission_rules_propertyId_idx" ON "commission_rules"("propertyId");

-- CreateIndex
CREATE INDEX "commission_rules_companyId_idx" ON "commission_rules"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "owner_accounts_bookingId_key" ON "owner_accounts"("bookingId");

-- CreateIndex
CREATE INDEX "owner_accounts_ownerId_idx" ON "owner_accounts"("ownerId");

-- CreateIndex
CREATE INDEX "owner_accounts_propertyId_idx" ON "owner_accounts"("propertyId");

-- CreateIndex
CREATE INDEX "owner_accounts_companyId_idx" ON "owner_accounts"("companyId");

-- CreateIndex
CREATE INDEX "owner_accounts_paidOut_idx" ON "owner_accounts"("paidOut");
