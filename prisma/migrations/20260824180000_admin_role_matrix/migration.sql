-- RBAC redesign (2026-08-24): replace the 4-value AdminDepartment overlay with
-- the 8-value AdminRole team matrix (see src/lib/admin-roles.ts).
--
-- Hand-written instead of prisma-generated so existing scoped admins are
-- MIGRATED, not silently un-scoped: dropping the column and recreating it
-- would reset every department admin to NULL = root admin (a privilege
-- escalation). Mapping old → new:
--   operations  → operations
--   finance     → finance
--   management  → operations  (its modules — bookings/properties/companies —
--                              sit closest to the new operations role)
--   supervision → support     (users/requests/support working area)

CREATE TYPE "AdminRole" AS ENUM ('product', 'tech', 'design', 'marketing', 'sales', 'operations', 'support', 'finance');

ALTER TABLE "users" ADD COLUMN "adminRole" "AdminRole";

UPDATE "users" SET "adminRole" = CASE "department"
  WHEN 'operations'::"AdminDepartment"  THEN 'operations'::"AdminRole"
  WHEN 'finance'::"AdminDepartment"     THEN 'finance'::"AdminRole"
  WHEN 'management'::"AdminDepartment"  THEN 'operations'::"AdminRole"
  WHEN 'supervision'::"AdminDepartment" THEN 'support'::"AdminRole"
END
WHERE "department" IS NOT NULL;

DROP INDEX IF EXISTS "users_department_idx";
ALTER TABLE "users" DROP COLUMN "department";
DROP TYPE "AdminDepartment";

CREATE INDEX "users_adminRole_idx" ON "users"("adminRole");
