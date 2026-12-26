-- CreateTable
CREATE TABLE "changelog_subscribers" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "changelog_subscribers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "changelog_notifications" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "succeeded" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "sentBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "changelog_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "changelog_subscribers_email_key" ON "changelog_subscribers"("email");

-- CreateIndex
CREATE INDEX "changelog_notifications_version_idx" ON "changelog_notifications"("version");
