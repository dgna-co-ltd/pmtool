import { ProjectExpense, RecurringExpense } from '@prisma/client';
import { ExpenseDto, RecurringExpenseDto } from '@pmtool/shared-types';

/** A @db.Date column comes back as UTC midnight of that calendar day. */
export function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function toExpenseDto(e: ProjectExpense): ExpenseDto {
  return {
    id: e.id,
    projectId: e.projectId,
    spentOn: dateKey(e.spentOn),
    categoryId: e.categoryId,
    description: e.description,
    amount: Number(e.amount),
    vendor: e.vendor,
    reference: e.reference,
    note: e.note,
    paymentStatus: e.paymentStatus,
    paymentMethod: e.paymentMethod,
    recurringExpenseId: e.recurringExpenseId,
    createdById: e.createdById,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

export function recurringStatus(
  r: Pick<RecurringExpense, 'paused' | 'endOn' | 'nextOn'>,
): RecurringExpenseDto['status'] {
  if (r.endOn && r.nextOn > r.endOn) return 'ENDED';
  return r.paused ? 'PAUSED' : 'ACTIVE';
}

export function toRecurringExpenseDto(
  r: RecurringExpense,
  written: { count: number; total: number },
): RecurringExpenseDto {
  return {
    id: r.id,
    projectId: r.projectId,
    categoryId: r.categoryId,
    description: r.description,
    amount: Number(r.amount),
    vendor: r.vendor,
    note: r.note,
    paymentMethod: r.paymentMethod,
    startOn: dateKey(r.startOn),
    endOn: r.endOn ? dateKey(r.endOn) : null,
    nextOn: dateKey(r.nextOn),
    dayOfMonth: r.startOn.getUTCDate(),
    status: recurringStatus(r),
    writtenCount: written.count,
    writtenTotal: written.total,
    createdById: r.createdById,
    createdAt: r.createdAt.toISOString(),
  };
}
