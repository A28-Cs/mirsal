-- DropForeignKey
ALTER TABLE "contracts" DROP CONSTRAINT "contracts_templateId_fkey";

-- DropForeignKey
ALTER TABLE "contracts" DROP CONSTRAINT "contracts_userId_fkey";

-- DropTable
DROP TABLE "contract_templates";

-- DropTable
DROP TABLE "contracts";

