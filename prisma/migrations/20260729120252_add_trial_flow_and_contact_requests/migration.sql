-- CreateEnum
CREATE TYPE "SuspensionReason" AS ENUM ('trial_expired', 'payment_failed', 'canceled', 'admin_action');

-- CreateEnum
CREATE TYPE "TrialExtensionStatus" AS ENUM ('pending', 'approved', 'rejected');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'trial_started';
ALTER TYPE "NotificationType" ADD VALUE 'trial_expired';
ALTER TYPE "NotificationType" ADD VALUE 'trial_extension_requested';
ALTER TYPE "NotificationType" ADD VALUE 'trial_extension_approved';
ALTER TYPE "NotificationType" ADD VALUE 'contact_request_new';

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "suspensionReason" "SuspensionReason",
ADD COLUMN     "trialEndsAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "trial_extension_requests" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "status" "TrialExtensionStatus" NOT NULL DEFAULT 'pending',
    "daysRequested" INTEGER NOT NULL DEFAULT 30,
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "adminNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trial_extension_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_requests" (
    "id" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "contactedAt" TIMESTAMP(3),
    "contactedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trial_extension_requests_companyId_idx" ON "trial_extension_requests"("companyId");

-- CreateIndex
CREATE INDEX "trial_extension_requests_status_idx" ON "trial_extension_requests"("status");

-- CreateIndex
CREATE INDEX "contact_requests_contactedAt_idx" ON "contact_requests"("contactedAt");

-- CreateIndex
CREATE INDEX "contact_requests_createdAt_idx" ON "contact_requests"("createdAt");

-- AddForeignKey
ALTER TABLE "trial_extension_requests" ADD CONSTRAINT "trial_extension_requests_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_extension_requests" ADD CONSTRAINT "trial_extension_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_extension_requests" ADD CONSTRAINT "trial_extension_requests_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_requests" ADD CONSTRAINT "contact_requests_contactedById_fkey" FOREIGN KEY ("contactedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
