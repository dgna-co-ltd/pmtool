-- CreateTable
CREATE TABLE "employee_positions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "jobTitle" TEXT,
    "managerId" TEXT,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_positions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_positions_organizationId_idx" ON "employee_positions"("organizationId");

-- CreateIndex
CREATE INDEX "employee_positions_departmentId_idx" ON "employee_positions"("departmentId");

-- CreateIndex
CREATE INDEX "employee_positions_managerId_idx" ON "employee_positions"("managerId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_positions_employeeId_departmentId_key" ON "employee_positions"("employeeId", "departmentId");

-- AddForeignKey
ALTER TABLE "employee_positions" ADD CONSTRAINT "employee_positions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_positions" ADD CONSTRAINT "employee_positions_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_positions" ADD CONSTRAINT "employee_positions_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_positions" ADD CONSTRAINT "employee_positions_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

