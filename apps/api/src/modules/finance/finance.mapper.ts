import { ProjectExpense } from '@prisma/client';
import { ExpenseDto } from '@pmtool/shared-types';

/** A @db.Date column comes back as UTC midnight of that calendar day. */
export function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function toExpenseDto(e: ProjectExpense): ExpenseDto {
  return {
    id: e.id,
    projectId: e.projectId,
    spentOn: dateKey(e.spentOn),
    category: e.category,
    description: e.description,
    amount: Number(e.amount),
    vendor: e.vendor,
    reference: e.reference,
    note: e.note,
    createdById: e.createdById,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}
