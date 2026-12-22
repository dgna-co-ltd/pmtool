import { z } from 'zod';
import { EXPENSE_PAYMENT_STATUSES, PAYMENT_METHODS, PROJECT_STATUSES } from '../common/enums';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD');
const categoryId = z.string().min(1, 'Vui lòng chọn hạng mục');
/** Whole dong. Capped well below Number.MAX_SAFE_INTEGER so totals stay exact in JSON. */
const amount = z
  .number()
  .int('Số tiền phải là số nguyên')
  .positive('Số tiền phải lớn hơn 0')
  .max(999_999_999_999);

export const createExpenseSchema = z.object({
  spentOn: isoDate,
  categoryId,
  description: z.string().trim().min(1).max(300),
  amount,
  vendor: z.string().trim().max(200).optional(),
  reference: z.string().trim().max(100).optional(),
  note: z.string().max(2000).optional(),
  /** Defaults to paid: most expenses are recorded once settled. */
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
});
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const updateExpenseSchema = z.object({
  spentOn: isoDate.optional(),
  categoryId: categoryId.optional(),
  description: z.string().trim().min(1).max(300).optional(),
  amount: amount.optional(),
  vendor: z.string().trim().max(200).nullable().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
});
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;

export const expenseSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  spentOn: isoDate,
  categoryId,
  description: z.string(),
  amount: z.number(),
  vendor: z.string().nullable(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable(),
  /** The monthly recurring expense that wrote this one, if any. */
  recurringExpenseId: z.string().nullable(),
  createdById: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ExpenseDto = z.infer<typeof expenseSchema>;

/** Organization-wide spending, one row per project the viewer can see that has at least one expense. */
export const financeOverviewSchema = z.object({
  total: z.number(),
  count: z.number(),
  /** What the running (not paused, not ended) monthly recurring expenses add up to per month. */
  recurringMonthly: z.number(),
  /** Expenses still marked unpaid. */
  unpaidTotal: z.number(),
  unpaidCount: z.number(),
  /** Categories with spending, in the organization's category order. */
  byCategory: z.array(z.object({ categoryId: z.string(), name: z.string(), total: z.number() })),
  /** Last 12 calendar months including the current one, oldest first; months without spending are 0. */
  byMonth: z.array(z.object({ month: z.string(), total: z.number() })),
  projects: z.array(
    z.object({
      projectId: z.string(),
      key: z.string(),
      name: z.string(),
      status: z.enum(PROJECT_STATUSES),
      total: z.number(),
      count: z.number(),
      lastSpentOn: isoDate.nullable(),
    }),
  ),
});
export type FinanceOverviewDto = z.infer<typeof financeOverviewSchema>;

/**
 * A cost repeated every month. On each due day the server writes an ordinary expense for it; if the start date
 * is in the past, the months already due are written straight away. The due day is the start date's day of
 * month, moved to the month's last day when the month is shorter.
 */
export const createRecurringExpenseSchema = z
  .object({
    startOn: isoDate,
    endOn: isoDate.optional(),
    categoryId,
    description: z.string().trim().min(1).max(300),
    amount,
    vendor: z.string().trim().max(200).optional(),
    note: z.string().max(2000).optional(),
    /** Copied onto each expense written; those start out unpaid. */
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  })
  .refine((v) => !v.endOn || v.endOn >= v.startOn, {
    message: 'Ngày kết thúc phải sau ngày bắt đầu',
    path: ['endOn'],
  });
export type CreateRecurringExpenseInput = z.infer<typeof createRecurringExpenseSchema>;

/** Changes apply to months not yet written; expenses already recorded stay as they are. */
export const updateRecurringExpenseSchema = z.object({
  categoryId: categoryId.optional(),
  description: z.string().trim().min(1).max(300).optional(),
  amount: amount.optional(),
  vendor: z.string().trim().max(200).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
  endOn: isoDate.nullable().optional(),
  /** Paused months are skipped, not written later on resume. */
  paused: z.boolean().optional(),
});
export type UpdateRecurringExpenseInput = z.infer<typeof updateRecurringExpenseSchema>;

export const RECURRING_EXPENSE_STATUSES = ['ACTIVE', 'PAUSED', 'ENDED'] as const;

export const recurringExpenseSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  categoryId,
  description: z.string(),
  amount: z.number(),
  vendor: z.string().nullable(),
  note: z.string().nullable(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable(),
  startOn: isoDate,
  endOn: isoDate.nullable(),
  nextOn: isoDate,
  dayOfMonth: z.number(),
  status: z.enum(RECURRING_EXPENSE_STATUSES),
  /** Expenses written so far and their sum. */
  writtenCount: z.number(),
  writtenTotal: z.number(),
  createdById: z.string(),
  createdAt: z.string(),
});
export type RecurringExpenseDto = z.infer<typeof recurringExpenseSchema>;

// ---- Expense categories (each organization's own list) ----

const categoryName = z.string().trim().min(1, 'Vui lòng nhập tên hạng mục').max(60);

export const MAX_FINANCE_CATEGORIES = 50;

export const createFinanceCategorySchema = z.object({ name: categoryName });
export type CreateFinanceCategoryInput = z.infer<typeof createFinanceCategorySchema>;

/** Archiving hides a category from the pickers; expenses already in it keep it. */
export const updateFinanceCategorySchema = z
  .object({ name: categoryName.optional(), archived: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.archived !== undefined, {
    message: 'Không có gì để cập nhật',
  });
export type UpdateFinanceCategoryInput = z.infer<typeof updateFinanceCategorySchema>;

/** Every category id of the organization, in the new order. */
export const reorderFinanceCategoriesSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_FINANCE_CATEGORIES),
});
export type ReorderFinanceCategoriesInput = z.infer<typeof reorderFinanceCategoriesSchema>;

export const financeCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number(),
  archived: z.boolean(),
  /** Expenses and recurring expenses filed under it; only an unused category can be deleted. */
  usageCount: z.number(),
});
export type FinanceCategoryDto = z.infer<typeof financeCategorySchema>;
