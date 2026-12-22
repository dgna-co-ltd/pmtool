-- Expense categories become each organization's own list. The six fixed categories are copied into every
-- organization (same order, Vietnamese names) and existing expenses and recurring expenses are moved onto them.

-- CreateTable
CREATE TABLE "finance_categories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_categories_organizationId_idx" ON "finance_categories"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_categories_organizationId_name_key" ON "finance_categories"("organizationId", "name");

-- AddForeignKey
ALTER TABLE "finance_categories" ADD CONSTRAINT "finance_categories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed the former fixed categories for every organization.
CREATE TEMP TABLE "_default_categories" ("code" TEXT, "name" TEXT, "position" INTEGER);
INSERT INTO "_default_categories" VALUES
  ('LABOR', 'Nhân sự', 0),
  ('EQUIPMENT', 'Thiết bị', 1),
  ('OUTSOURCING', 'Thuê ngoài', 2),
  ('SOFTWARE', 'Phần mềm, dịch vụ', 3),
  ('TRAVEL', 'Đi lại, công tác', 4),
  ('OTHER', 'Khác', 5);

INSERT INTO "finance_categories" ("id", "organizationId", "name", "position", "updatedAt")
SELECT 'fc' || substr(md5(o."id" || d."code" || random()::text), 1, 23), o."id", d."name", d."position", CURRENT_TIMESTAMP
FROM "organizations" o CROSS JOIN "_default_categories" d;

-- Move expenses onto them.
ALTER TABLE "project_expenses" ADD COLUMN "categoryId" TEXT;
UPDATE "project_expenses" e SET "categoryId" = c."id"
FROM "_default_categories" d, "finance_categories" c
WHERE d."code" = e."category"::TEXT AND c."organizationId" = e."organizationId" AND c."name" = d."name";
ALTER TABLE "project_expenses" ALTER COLUMN "categoryId" SET NOT NULL, DROP COLUMN "category";

ALTER TABLE "recurring_expenses" ADD COLUMN "categoryId" TEXT;
UPDATE "recurring_expenses" e SET "categoryId" = c."id"
FROM "_default_categories" d, "finance_categories" c
WHERE d."code" = e."category"::TEXT AND c."organizationId" = e."organizationId" AND c."name" = d."name";
ALTER TABLE "recurring_expenses" ALTER COLUMN "categoryId" SET NOT NULL, DROP COLUMN "category";

DROP TABLE "_default_categories";

-- DropEnum
DROP TYPE "ExpenseCategory";

-- CreateIndex
CREATE INDEX "project_expenses_categoryId_idx" ON "project_expenses"("categoryId");

-- CreateIndex
CREATE INDEX "recurring_expenses_categoryId_idx" ON "recurring_expenses"("categoryId");

-- AddForeignKey
ALTER TABLE "project_expenses" ADD CONSTRAINT "project_expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "finance_categories"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "finance_categories"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
