-- CreateEnum
CREATE TYPE "AdminDepartment" AS ENUM ('management', 'operations', 'finance', 'supervision');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "soldAt" TIMESTAMP(3),
ADD COLUMN     "soldById" TEXT;

-- AlterTable
ALTER TABLE "contact_requests" ADD COLUMN     "assignedToId" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "department" "AdminDepartment";

-- CreateIndex
CREATE INDEX "companies_soldById_idx" ON "companies"("soldById");

-- CreateIndex
CREATE INDEX "contact_requests_assignedToId_idx" ON "contact_requests"("assignedToId");

-- CreateIndex
CREATE INDEX "users_department_idx" ON "users"("department");

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_soldById_fkey" FOREIGN KEY ("soldById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_requests" ADD CONSTRAINT "contact_requests_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
