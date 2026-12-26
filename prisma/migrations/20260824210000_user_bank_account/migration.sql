-- Self-service payout bank account (settings «الحساب البنكي»).
-- Nullable by design: users add their details themselves; cleaning/maintenance
-- workers never do (the settings section and PUT /api/account/bank refuse them).
ALTER TABLE "users" ADD COLUMN "bankName" TEXT;
ALTER TABLE "users" ADD COLUMN "bankAccountHolder" TEXT;
ALTER TABLE "users" ADD COLUMN "bankIban" TEXT;
