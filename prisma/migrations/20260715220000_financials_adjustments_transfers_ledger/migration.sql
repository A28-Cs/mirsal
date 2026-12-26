-- Financials upgrade: adjustments/corrective entries, transfers & owner settlements

-- 1) Extend TransactionType enum (idempotent).
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'adjustment';
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'corrective_entry';
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'settlement';
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'transfer';

-- 2) Transaction: new columns + relax NOT NULLs so corrective/adjustment
--    entries need not tie to a property/owner/booking.
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "companyId" TEXT;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "reversesId" TEXT;
ALTER TABLE "transactions" ALTER COLUMN "ownerId" DROP NOT NULL;
ALTER TABLE "transactions" ALTER COLUMN "propertyId" DROP NOT NULL;

-- Self-FK for corrective entries (guard against re-run).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'transactions_reversesId_fkey'
  ) THEN
    ALTER TABLE "transactions"
      ADD CONSTRAINT "transactions_reversesId_fkey"
      FOREIGN KEY ("reversesId") REFERENCES "transactions"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "transactions_companyId_idx" ON "transactions"("companyId");
CREATE INDEX IF NOT EXISTS "transactions_reversesId_idx" ON "transactions"("reversesId");

-- 3) Transfer enums + table.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TransferType') THEN
    CREATE TYPE "TransferType" AS ENUM ('internal', 'owner_settlement');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TransferStatus') THEN
    CREATE TYPE "TransferStatus" AS ENUM ('pending', 'completed', 'failed', 'canceled');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "transfers" (
  "id" TEXT NOT NULL,
  "type" "TransferType" NOT NULL,
  "status" "TransferStatus" NOT NULL DEFAULT 'pending',
  "amount" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'SAR',
  "fromAccount" TEXT NOT NULL,
  "toAccount" TEXT NOT NULL,
  "ownerId" TEXT,
  "companyId" TEXT,
  "reference" TEXT,
  "description" TEXT NOT NULL,
  "notes" TEXT,
  "ledgerTxIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "executedAt" TIMESTAMP(3),
  CONSTRAINT "transfers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "transfers_type_idx" ON "transfers"("type");
CREATE INDEX IF NOT EXISTS "transfers_status_idx" ON "transfers"("status");
CREATE INDEX IF NOT EXISTS "transfers_ownerId_idx" ON "transfers"("ownerId");
CREATE INDEX IF NOT EXISTS "transfers_companyId_idx" ON "transfers"("companyId");
