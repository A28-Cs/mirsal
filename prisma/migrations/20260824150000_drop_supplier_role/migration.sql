-- VIORA — remove the `supplier` role end-to-end (client decision 2026-08-24:
-- «شيل الموردين نهائياً»). The Store («المتجر») becomes ADMIN-MANAGED: the
-- admin adds/edits/deletes every product, so a Product no longer has an owner.
--
-- Postgres cannot DROP VALUE from an enum, so UserRole and CompanyType are
-- each rebuilt (CREATE _new / cast / RENAME / DROP old — the same pattern
-- already used by 20260818112826_drop_contract_notification_types). Two
-- columns per enum are cast, not one — easy to miss:
--   UserRole    -> users.role, task_audits."actorRole"
--   CompanyType -> companies.type (HAS a DEFAULT), company_partnerships."executorType"
-- A column DEFAULT cannot be cast automatically, hence the DROP/SET DEFAULT
-- around the companies.type cast.
--
-- PlanAudience also loses 'supplier' (step 6) but KEEPS 'owner' — owners are
-- never billed any more (a separate, non-schema app-level change: the
-- pre-existing 'owner-single' Plan/Company/Subscription rows are kept,
-- inert, not deleted, so historic Payment links are never orphaned).
-- plans.audience has DEFAULT 'all', so it needs the same DROP/SET dance.
--
-- PartyType.vendor is an UNRELATED finance counterparty ("supplier of goods/
-- services" in the accounting sense) and is untouched.
--
-- 2026-08-24 (live): the first deploy attempt hit exactly the case this
-- migration was designed to catch — a real `supplier` user still on
-- production (a demo/trial account, confirmed with the client: safe to
-- delete). Rather than requiring a human to run a separate cleanup script
-- against production by hand before every deploy of this migration (which
-- doesn't scale to preview/staging/other environments either), step 1 below
-- now does that cleanup itself, idempotently, for the categories that are
-- unambiguously safe to auto-clean:
--   - users/companies of type 'supplier' (accounts, not activity records)
--   - products.supplierId (already nulled by ON DELETE SET NULL if the user
--     goes first, but done explicitly so a reviewer sees it happen)
--   - plans with audience 'supplier' (retagged to 'all' + hidden first if a
--     live subscription still points at one — RESTRICT guard — then deleted)
-- task_audits and company_partnerships are deliberately NOT auto-cleaned —
-- they are activity/audit history, not accounts, and a non-zero count there
-- means an actual supplier did something on the platform, which needs a
-- human decision (see the guard in step 2), not a silent delete.

-- ─────────────────────────────────────────────────────────────────────────
-- 1) CLEANUP (idempotent — safe to run again if a prior attempt partially
--    applied). Order matters: null the FK, resolve the RESTRICT-guarded
--    plan reference, THEN delete the accounts.
-- ─────────────────────────────────────────────────────────────────────────
UPDATE "products" SET "supplierId" = NULL WHERE "supplierId" IS NOT NULL;

UPDATE "plans" SET "audience" = 'all', "visible" = false
 WHERE "audience" = 'supplier'
   AND EXISTS (SELECT 1 FROM "subscriptions" s WHERE s."planId" = "plans"."id");
DELETE FROM "plans" WHERE "audience" = 'supplier';

DELETE FROM "users" WHERE "role" = 'supplier';
DELETE FROM "companies" WHERE "type" = 'supplier';

-- ─────────────────────────────────────────────────────────────────────────
-- 2) GUARD — only for activity/audit history, which must never be silently
--    deleted. Refuses to run rather than losing data via the enum cast.
-- ─────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  n_audits       bigint;
  n_partnerships bigint;
BEGIN
  SELECT count(*) INTO n_audits       FROM "task_audits"          WHERE "actorRole"    = 'supplier';
  SELECT count(*) INTO n_partnerships FROM "company_partnerships" WHERE "executorType" = 'supplier';

  IF n_audits + n_partnerships > 0 THEN
    RAISE EXCEPTION
      'Refusing to drop the supplier role: % task-audit row(s) and % partnership(s) still reference it. These are activity history, not accounts — decide by hand whether to relabel or delete them (see the migration header), then re-deploy.',
      n_audits, n_partnerships;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────
-- 3) AlterEnum: UserRole (users.role, task_audits."actorRole")
-- ─────────────────────────────────────────────────────────────────────────
BEGIN;
CREATE TYPE "UserRole_new" AS ENUM ('admin', 'operator', 'cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker', 'owner');
ALTER TABLE "users"       ALTER COLUMN "role"        TYPE "UserRole_new" USING ("role"::text::"UserRole_new");
ALTER TABLE "task_audits" ALTER COLUMN "actorRole"   TYPE "UserRole_new" USING ("actorRole"::text::"UserRole_new");
ALTER TYPE "UserRole" RENAME TO "UserRole_old";
ALTER TYPE "UserRole_new" RENAME TO "UserRole";
DROP TYPE "public"."UserRole_old";
COMMIT;

-- ─────────────────────────────────────────────────────────────────────────
-- 4) AlterEnum: CompanyType (companies.type has DEFAULT 'operator';
--    company_partnerships."executorType")
-- ─────────────────────────────────────────────────────────────────────────
BEGIN;
CREATE TYPE "CompanyType_new" AS ENUM ('operator', 'cleaning', 'maintenance', 'owner');
ALTER TABLE "companies" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "companies"            ALTER COLUMN "type"         TYPE "CompanyType_new" USING ("type"::text::"CompanyType_new");
ALTER TABLE "company_partnerships" ALTER COLUMN "executorType" TYPE "CompanyType_new" USING ("executorType"::text::"CompanyType_new");
ALTER TYPE "CompanyType" RENAME TO "CompanyType_old";
ALTER TYPE "CompanyType_new" RENAME TO "CompanyType";
DROP TYPE "public"."CompanyType_old";
ALTER TABLE "companies" ALTER COLUMN "type" SET DEFAULT 'operator';
COMMIT;

-- ─────────────────────────────────────────────────────────────────────────
-- 5) DropColumn: products."supplierId" (FK + index go with it)
-- ─────────────────────────────────────────────────────────────────────────
ALTER TABLE "products" DROP CONSTRAINT "products_supplierId_fkey";
DROP INDEX "products_supplierId_idx";
ALTER TABLE "products" DROP COLUMN "supplierId";

-- ─────────────────────────────────────────────────────────────────────────
-- 6) AlterEnum: PlanAudience (plans.audience has DEFAULT 'all'). 'owner'
--    stays — see the note at the top of this file.
-- ─────────────────────────────────────────────────────────────────────────
BEGIN;
CREATE TYPE "PlanAudience_new" AS ENUM ('operator', 'cleaning', 'maintenance', 'owner', 'all');
ALTER TABLE "plans" ALTER COLUMN "audience" DROP DEFAULT;
ALTER TABLE "plans" ALTER COLUMN "audience" TYPE "PlanAudience_new" USING ("audience"::text::"PlanAudience_new");
ALTER TYPE "PlanAudience" RENAME TO "PlanAudience_old";
ALTER TYPE "PlanAudience_new" RENAME TO "PlanAudience";
DROP TYPE "public"."PlanAudience_old";
ALTER TABLE "plans" ALTER COLUMN "audience" SET DEFAULT 'all';
COMMIT;
