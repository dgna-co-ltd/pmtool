-- CreateEnum
CREATE TYPE "ExpensePaymentStatus" AS ENUM ('PAID', 'UNPAID');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'CARD', 'E_WALLET', 'OTHER');

-- AlterTable
ALTER TABLE "project_expenses" ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "paymentStatus" "ExpensePaymentStatus" NOT NULL DEFAULT 'PAID';

-- AlterTable
ALTER TABLE "recurring_expenses" ADD COLUMN     "paymentMethod" "PaymentMethod";

