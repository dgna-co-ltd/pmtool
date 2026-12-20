-- AlterTable
ALTER TABLE "project_expenses" ADD COLUMN     "recurringExpenseId" TEXT;

-- CreateTable
CREATE TABLE "recurring_expenses" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "vendor" TEXT,
    "note" TEXT,
    "startOn" DATE NOT NULL,
    "endOn" DATE,
    "nextOn" DATE NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurring_expenses_organizationId_idx" ON "recurring_expenses"("organizationId");

-- CreateIndex
CREATE INDEX "recurring_expenses_projectId_idx" ON "recurring_expenses"("projectId");

-- CreateIndex
CREATE INDEX "recurring_expenses_nextOn_idx" ON "recurring_expenses"("nextOn");

-- CreateIndex
CREATE UNIQUE INDEX "project_expenses_recurringExpenseId_spentOn_key" ON "project_expenses"("recurringExpenseId", "spentOn");

-- AddForeignKey
ALTER TABLE "project_expenses" ADD CONSTRAINT "project_expenses_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "recurring_expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

