-- Deleting a user is now a deliberate "wipe this account and everything it
-- authored/manages" decision, guarded behind a 409 confirm-with-counts step
-- and an explicit ?force=true in the API (see DELETE /api/users/[id]).
-- These 7 relations were the only REQUIRED, un-annotated foreign keys to
-- "users" (Prisma's implicit default for those is ON DELETE RESTRICT, which
-- is what made every delete of an active user fail with a raw FK violation).
-- Payment/Transaction/OwnerAccount rows are financial records and are
-- deliberately NOT touched here: they're already optional/unconstrained FKs
-- to property/booking, so they survive this cascade untouched.

-- Property.owner
ALTER TABLE "properties" DROP CONSTRAINT "properties_ownerId_fkey";
ALTER TABLE "properties" ADD CONSTRAINT "properties_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Property.operator
ALTER TABLE "properties" DROP CONSTRAINT "properties_operatorId_fkey";
ALTER TABLE "properties" ADD CONSTRAINT "properties_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Task.creator
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_createdBy_fkey";
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- SupportTicket.user
ALTER TABLE "support_tickets" DROP CONSTRAINT "support_tickets_userId_fkey";
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- SupportReply.author
ALTER TABLE "support_replies" DROP CONSTRAINT "support_replies_authorId_fkey";
ALTER TABLE "support_replies" ADD CONSTRAINT "support_replies_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Contract.user
ALTER TABLE "contracts" DROP CONSTRAINT "contracts_userId_fkey";
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- TrialExtensionRequest.requestedBy
ALTER TABLE "trial_extension_requests" DROP CONSTRAINT "trial_extension_requests_requestedById_fkey";
ALTER TABLE "trial_extension_requests" ADD CONSTRAINT "trial_extension_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Pre-existing gap found while wiring the above: Booking.unit/property and
-- Task.unit/property were ALSO required + un-annotated (-> RESTRICT), so a
-- property/unit delete already couldn't reach its bookings/tasks before this
-- migration (independent pre-existing bug, same root cause). Needed for the
-- owner/operator cascade above to actually reach bookings and tasks.
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_unitId_fkey";
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bookings" DROP CONSTRAINT "bookings_propertyId_fkey";
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tasks" DROP CONSTRAINT "tasks_unitId_fkey";
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tasks" DROP CONSTRAINT "tasks_propertyId_fkey";
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
