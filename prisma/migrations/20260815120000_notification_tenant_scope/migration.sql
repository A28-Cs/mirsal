-- Scope notifications to a tenant.
--
-- Until now a notification with userId = NULL was a "broadcast" that
-- `notificationWhere()` showed to EVERY operator, owner and supervisor on the
-- platform, regardless of which company the event belonged to. Operational
-- alerts carry guest names, unit numbers and stay dates, so one tenant's
-- routine booking alert was rendered in every other tenant's notification bell.
--
-- Reach is now decided by an explicit `audience` column instead of being
-- inferred from userId being NULL.

-- AlterTable: add the scoping columns. All nullable / defaulted, so this is a
-- non-breaking change that the currently-deployed code keeps running against.
ALTER TABLE "notifications" ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'platform';
ALTER TABLE "notifications" ADD COLUMN "companyId" TEXT;
ALTER TABLE "notifications" ADD COLUMN "propertyId" TEXT;

-- Backfill, step 1: personally-addressed rows carry their own scope already —
-- they are delivered on userId alone, so they migrate across intact.
UPDATE "notifications" SET "audience" = 'user' WHERE "userId" IS NOT NULL;

-- Backfill, step 2: historical broadcasts (userId IS NULL) CANNOT be
-- attributed. A notification's body is free text and its actionUrl is generic
-- ('/bookings'), so there is no link back to the property or company that
-- produced it. They keep the 'platform' default from the ADD COLUMN above,
-- which means they become visible to platform admins only. That is the only
-- safe resting place for a row of unknown tenancy: showing it to everyone is
-- the bug being fixed here.

-- Backfill, step 3: drop unattributable broadcasts older than 30 days. These
-- are stale operational chatter ("new booking", "task created") that no longer
-- has any value to an admin, and retaining another tenant's guest names in a
-- table nobody can scope is not worth it. Recent ones are kept so a genuine
-- platform alert from the last month is not lost. Personal notifications
-- (userId IS NOT NULL) are never touched.
DELETE FROM "notifications"
WHERE "userId" IS NULL
  AND "createdAt" < NOW() - INTERVAL '30 days';

-- CreateIndex: serves the operator broadcast lookup (audience + companyId).
CREATE INDEX "notifications_audience_companyId_idx" ON "notifications"("audience", "companyId");

-- CreateIndex: serves the owner broadcast lookup, which joins out via propertyId.
CREATE INDEX "notifications_audience_propertyId_idx" ON "notifications"("audience", "propertyId");

-- AddForeignKey: propertyId lets an OWNER be scoped by property.ownerId, which
-- companyId cannot do (an owner's companyId is their own billing shell).
ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
