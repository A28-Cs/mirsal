-- Drop the owner<->operating-company property-assignment handshake.
-- Assigning a property is direct/instant again: owner accounts are created and
-- managed by their operating company now (User.managedByCompanyId), so there is
-- no second party left waiting to approve a link it did not choose.
--
-- properties."operatorId" deliberately STAYS nullable — a property with no
-- operating company is still a valid state, shown as «غير مسند» in the UI.

-- 1) Resurrect guard. Dropping "operatorConfirmed" below activates every link
--    the column was hiding, because the link itself was already written to the
--    property row. That is what we want for a still-pending assignment, but NOT
--    for one the operator already rejected or the requester withdrew (no pending
--    request left). Clear those. Must run while the column and the request table
--    both still exist.
--    There is no owner-side equivalent: properties."ownerId" is NOT NULL, so an
--    owner-rejected link cannot be cleared and becomes active instead. That is
--    accepted under the operator-managed-owner model — the operating company can
--    reassign the property directly.
--    Pending RE-assignment requests (target company held only on the request row,
--    property untouched) simply disappear; the property keeps its current
--    operator and can be reassigned instantly.
UPDATE "properties" p
SET "companyId" = NULL, "operatorId" = NULL
WHERE p."operatorConfirmed" = false
  AND NOT EXISTS (
    SELECT 1 FROM "property_assignment_requests" r
    WHERE r."propertyId" = p."id"
      AND r."recipient" = 'operator'
      AND r."status" = 'pending'
  );

-- 2) Notifications typed with the values removed in step 3 must go first — the
--    USING cast below cannot map a value that no longer exists in the enum.
DELETE FROM "notifications"
WHERE "type" IN (
  'property_assignment_requested',
  'property_assignment_approved',
  'property_assignment_rejected',
  'property_assignment_ended'
);

-- 3) AlterEnum: drop the four property_assignment_* values.
--    Built dynamically from the values the target database actually has, rather
--    than from a hardcoded list as in 20260818112826_drop_contract_notification_types.
--    A hardcoded list is a snapshot of one branch's schema, and would silently
--    delete any NotificationType value added by a migration that lands before
--    this one (payment_failed / payment_after_cancel already do exactly that).
BEGIN;
DO $$
DECLARE surviving text;
BEGIN
  SELECT string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder)
    INTO surviving
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
   WHERE t.typname = 'NotificationType'
     AND e.enumlabel NOT LIKE 'property_assignment_%';
  EXECUTE format('CREATE TYPE "NotificationType_new" AS ENUM (%s)', surviving);
END $$;
ALTER TABLE "notifications" ALTER COLUMN "type" TYPE "NotificationType_new" USING ("type"::text::"NotificationType_new");
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
ALTER TYPE "NotificationType_new" RENAME TO "NotificationType";
DROP TYPE "public"."NotificationType_old";
COMMIT;

-- 4) DropTable (its foreign keys and indexes go with it) + DropEnum.
DROP TABLE "property_assignment_requests";
DROP TYPE "PropertyAssignmentParty";
DROP TYPE "PropertyAssignmentStatus";

-- 5) DropColumn: the handshake flags themselves.
ALTER TABLE "properties" DROP COLUMN "ownerConfirmed", DROP COLUMN "operatorConfirmed";
