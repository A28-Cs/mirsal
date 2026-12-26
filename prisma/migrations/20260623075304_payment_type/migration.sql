-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('deposit', 'remaining', 'full', 'custom');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "type" "PaymentType" NOT NULL DEFAULT 'full';
