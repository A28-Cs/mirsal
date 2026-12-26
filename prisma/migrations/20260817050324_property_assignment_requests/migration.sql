-- CreateEnum
CREATE TYPE "PropertyAssignmentParty" AS ENUM ('owner', 'operator');

-- CreateEnum
CREATE TYPE "PropertyAssignmentStatus" AS ENUM ('pending', 'approved', 'rejected', 'withdrawn', 'ended');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'property_assignment_requested';
ALTER TYPE "NotificationType" ADD VALUE 'property_assignment_approved';
ALTER TYPE "NotificationType" ADD VALUE 'property_assignment_rejected';
ALTER TYPE "NotificationType" ADD VALUE 'property_assignment_ended';

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "operatorConfirmed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ownerConfirmed" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "operatorId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "property_assignment_requests" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "recipient" "PropertyAssignmentParty" NOT NULL,
    "status" "PropertyAssignmentStatus" NOT NULL DEFAULT 'pending',
    "ownerId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "respondedById" TEXT,
    "respondedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_assignment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "property_assignment_requests_propertyId_status_idx" ON "property_assignment_requests"("propertyId", "status");

-- CreateIndex
CREATE INDEX "property_assignment_requests_companyId_status_idx" ON "property_assignment_requests"("companyId", "status");

-- CreateIndex
CREATE INDEX "property_assignment_requests_ownerId_status_idx" ON "property_assignment_requests"("ownerId", "status");

-- AddForeignKey
ALTER TABLE "property_assignment_requests" ADD CONSTRAINT "property_assignment_requests_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_assignment_requests" ADD CONSTRAINT "property_assignment_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_assignment_requests" ADD CONSTRAINT "property_assignment_requests_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
