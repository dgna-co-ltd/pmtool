-- AlterTable
ALTER TABLE "programs" ADD COLUMN     "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM';

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM';

