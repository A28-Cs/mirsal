-- AlterEnum
ALTER TYPE "PlanAudience" ADD VALUE 'owner';

-- DropForeignKey
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_propertyId_fkey";

-- AlterTable
ALTER TABLE "plans" ADD COLUMN     "isCustomPrice" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
