-- CreateIndex
CREATE INDEX "blocked_partners_blockedUserId_idx" ON "blocked_partners"("blockedUserId");

-- CreateIndex
CREATE INDEX "blocked_partners_blockedCompanyId_idx" ON "blocked_partners"("blockedCompanyId");
