-- Add Channex property ID to Property for multi-tenant channel management.
-- Each VIORA property gets its own Channex property_id once connected.
ALTER TABLE "properties" ADD COLUMN "channexPropertyId" TEXT;
CREATE UNIQUE INDEX "properties_channexPropertyId_key" ON "properties"("channexPropertyId");