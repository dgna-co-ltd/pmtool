-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('LABOR', 'EQUIPMENT', 'OUTSOURCING', 'SOFTWARE', 'TRAVEL', 'OTHER');

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "financeAccess" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "project_expenses" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "spentOn" DATE NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "vendor" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_expenses_organizationId_idx" ON "project_expenses"("organizationId");

-- CreateIndex
CREATE INDEX "project_expenses_projectId_spentOn_idx" ON "project_expenses"("projectId", "spentOn");

-- AddForeignKey
ALTER TABLE "project_expenses" ADD CONSTRAINT "project_expenses_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_expenses" ADD CONSTRAINT "project_expenses_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

