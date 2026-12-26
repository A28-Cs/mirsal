-- CreateTable
CREATE TABLE "blocked_partners" (
    "id" TEXT NOT NULL,
    "blockerCompanyId" TEXT NOT NULL,
    "blockedUserId" TEXT,
    "blockedCompanyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "blocked_partners_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "blocked_partners_blockerCompanyId_idx" ON "blocked_partners"("blockerCompanyId");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_partners_blockerCompanyId_blockedUserId_key" ON "blocked_partners"("blockerCompanyId", "blockedUserId");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_partners_blockerCompanyId_blockedCompanyId_key" ON "blocked_partners"("blockerCompanyId", "blockedCompanyId");
