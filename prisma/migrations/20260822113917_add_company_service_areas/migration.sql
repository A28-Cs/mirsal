-- CreateTable
CREATE TABLE "company_service_areas" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "neighborhoods" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_service_areas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_service_areas_companyId_idx" ON "company_service_areas"("companyId");

-- CreateIndex
CREATE INDEX "company_service_areas_city_idx" ON "company_service_areas"("city");

-- CreateIndex
CREATE UNIQUE INDEX "company_service_areas_companyId_city_key" ON "company_service_areas"("companyId", "city");

-- AddForeignKey
ALTER TABLE "company_service_areas" ADD CONSTRAINT "company_service_areas_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
