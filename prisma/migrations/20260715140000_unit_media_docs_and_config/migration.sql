-- Unit Management enhancement:
--   1) Per-unit access instructions + default check-in/out configuration
--   2) Unit-scoped documents cabinet (unit_documents)

-- 1) New unit configuration columns.
ALTER TABLE "units"
  ADD COLUMN "accessInstructions" TEXT,
  ADD COLUMN "defaultCheckIn"  TEXT NOT NULL DEFAULT '15:00',
  ADD COLUMN "defaultCheckOut" TEXT NOT NULL DEFAULT '12:00';

-- 2) Unit documents.
CREATE TABLE "unit_documents" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "category" TEXT NOT NULL DEFAULT 'other',
    "fileData" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL DEFAULT 0,
    "fileType" TEXT NOT NULL DEFAULT 'application/pdf',
    "unitId" TEXT NOT NULL,
    "companyId" TEXT,
    "uploadedBy" TEXT,
    "uploaderName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "unit_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "unit_documents_unitId_idx" ON "unit_documents"("unitId");
CREATE INDEX "unit_documents_companyId_idx" ON "unit_documents"("companyId");

ALTER TABLE "unit_documents"
  ADD CONSTRAINT "unit_documents_unitId_fkey"
  FOREIGN KEY ("unitId") REFERENCES "units"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
