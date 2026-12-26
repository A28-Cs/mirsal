-- Property Management enhancement:
--   1) property-level image gallery (multiple image data-URLs)
--   2) property_documents table linking documents DIRECTLY to a property
--      (separate from the owner-scoped `contracts` archive)

-- 1) Property images -------------------------------------------------------
ALTER TABLE "properties"
  ADD COLUMN "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 2) Property documents ----------------------------------------------------
CREATE TABLE "property_documents" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "category" TEXT NOT NULL DEFAULT 'other',
    "fileData" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL DEFAULT 0,
    "fileType" TEXT NOT NULL DEFAULT 'application/pdf',
    "propertyId" TEXT NOT NULL,
    "companyId" TEXT,
    "uploadedBy" TEXT,
    "uploaderName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "property_documents_propertyId_idx" ON "property_documents"("propertyId");
CREATE INDEX "property_documents_companyId_idx" ON "property_documents"("companyId");

-- Cascade-delete a property's documents when the property is removed.
ALTER TABLE "property_documents"
  ADD CONSTRAINT "property_documents_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
