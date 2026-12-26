-- CreateTable
CREATE TABLE "site_visitors" (
    "id" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "visitCount" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "site_visitors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_visitors_lastSeenAt_idx" ON "site_visitors"("lastSeenAt");
