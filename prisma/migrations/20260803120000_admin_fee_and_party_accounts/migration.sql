-- Administrative fee (المصاريف الإدارية) + two-party (admin hub <-> counterparty) ledger.
--
-- SEMANTIC CHANGE: transfers.amount now holds the NET wired amount
-- (gross - adminFee). The pre-fee figure moves to transfers.grossAmount, which
-- is backfilled from amount for every existing row. Existing rows have
-- adminFee = 0, so gross == net and nothing is restated.
--
-- NO counterparty backfill by design: SQL cannot cheaply reach
-- booking.guestName, and a wrong attribution is unrecoverable. Legacy rows
-- (counterpartyType IS NULL) resolve at READ time — see
-- src/lib/finance/party-accounts.ts -> resolveLegacyParty.

-- 1) Enums.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PartyType') THEN
    CREATE TYPE "PartyType" AS ENUM ('owner', 'company', 'vendor', 'guest', 'staff', 'unassigned');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TxDirection') THEN
    CREATE TYPE "TxDirection" AS ENUM ('inbound', 'outbound');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AdminFeeMode') THEN
    CREATE TYPE "AdminFeeMode" AS ENUM ('on_top', 'deducted');
  END IF;
END $$;

-- 2) Transaction — all columns defaulted/nullable, so every existing row stays
--    valid and reads as "no fee, unattributed".
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "adminFee" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "adminFeeRate" DOUBLE PRECISION;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "adminFeeMode" "AdminFeeMode";
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "counterpartyType" "PartyType";
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "counterpartyId" TEXT;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "counterpartyName" TEXT;
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "direction" "TxDirection";

CREATE INDEX IF NOT EXISTS "transactions_counterpartyType_counterpartyId_idx"
  ON "transactions"("counterpartyType", "counterpartyId");
CREATE INDEX IF NOT EXISTS "transactions_direction_idx" ON "transactions"("direction");

-- 3) Transfer.
ALTER TABLE "transfers" ADD COLUMN IF NOT EXISTS "grossAmount" INTEGER;
ALTER TABLE "transfers" ADD COLUMN IF NOT EXISTS "adminFee" INTEGER NOT NULL DEFAULT 0;
UPDATE "transfers" SET "grossAmount" = "amount" WHERE "grossAmount" IS NULL;

-- 4) Company per-tenant override (NULL = inherit the platform default).
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "adminFeeRate" DOUBLE PRECISION;

-- 5) Platform default as a runtime app setting the admin can change from
--    /settings (see src/lib/finance/admin-fee.ts + SETTING_KEYS.adminFeeRate).
INSERT INTO "app_settings" ("key", "value", "updatedAt", "createdAt")
VALUES ('admin_fee_rate', '4', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;
