import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateExpenseInput,
  CreateRecurringExpenseInput,
  ExpenseDto,
  FinanceCategoryDto,
  FinanceOverviewDto,
  RecurringExpenseDto,
  UpdateExpenseInput,
  UpdateRecurringExpenseInput,
} from '@pmtool/shared-types';
import { apiRequest } from '../http-client';

export const financeKeys = {
  all: (orgSlug: string) => ['organizations', orgSlug, 'finance'] as const,
  overview: (orgSlug: string) => ['organizations', orgSlug, 'finance', 'overview'] as const,
  expenses: (orgSlug: string, projectKey: string) =>
    ['organizations', orgSlug, 'finance', 'expenses', projectKey] as const,
};

function expensesUrl(orgSlug: string, projectKey: string) {
  return `/api/v1/organizations/${orgSlug}/projects/${projectKey}/expenses`;
}

/** Pass `enabled: false` for someone without finance access, so the page never asks (the API would refuse). */
export function useProjectExpenses(orgSlug: string | undefined, projectKey: string | undefined, enabled = true) {
  return useQuery({
    queryKey: financeKeys.expenses(orgSlug ?? '', projectKey ?? ''),
    queryFn: () => apiRequest<ExpenseDto[]>(expensesUrl(orgSlug!, projectKey!)),
    enabled: enabled && Boolean(orgSlug) && Boolean(projectKey),
  });
}

export function useFinanceOverview(orgSlug: string | undefined, enabled = true) {
  return useQuery({
    queryKey: financeKeys.overview(orgSlug ?? ''),
    queryFn: () => apiRequest<FinanceOverviewDto>(`/api/v1/organizations/${orgSlug}/finance/overview`),
    enabled: enabled && Boolean(orgSlug),
  });
}

function useInvalidateFinance(orgSlug: string | undefined) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: financeKeys.all(orgSlug ?? '') });
}

export function useCreateExpense(orgSlug: string | undefined, projectKey: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  return useMutation({
    mutationFn: (input: CreateExpenseInput) =>
      apiRequest<ExpenseDto>(expensesUrl(orgSlug!, projectKey!), { method: 'POST', body: input }),
    onSuccess: invalidate,
  });
}

export function useUpdateExpense(orgSlug: string | undefined, projectKey: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  return useMutation({
    mutationFn: ({ expenseId, input }: { expenseId: string; input: UpdateExpenseInput }) =>
      apiRequest<ExpenseDto>(`${expensesUrl(orgSlug!, projectKey!)}/${expenseId}`, { method: 'PATCH', body: input }),
    onSuccess: invalidate,
  });
}

export function useDeleteExpense(orgSlug: string | undefined, projectKey: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  return useMutation({
    mutationFn: (expenseId: string) =>
      apiRequest<void>(`${expensesUrl(orgSlug!, projectKey!)}/${expenseId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

function recurringUrl(orgSlug: string, projectKey: string) {
  return `/api/v1/organizations/${orgSlug}/projects/${projectKey}/recurring-expenses`;
}

export function useRecurringExpenses(orgSlug: string | undefined, projectKey: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...financeKeys.all(orgSlug ?? ''), 'recurring', projectKey ?? ''] as const,
    queryFn: () => apiRequest<RecurringExpenseDto[]>(recurringUrl(orgSlug!, projectKey!)),
    enabled: enabled && Boolean(orgSlug) && Boolean(projectKey),
  });
}

/** Creating one may write past months straight away, so every finance view is refreshed. */
export function useCreateRecurringExpense(orgSlug: string | undefined, projectKey: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  return useMutation({
    mutationFn: (input: CreateRecurringExpenseInput) =>
      apiRequest<RecurringExpenseDto>(recurringUrl(orgSlug!, projectKey!), { method: 'POST', body: input }),
    onSuccess: invalidate,
  });
}

export function useUpdateRecurringExpense(orgSlug: string | undefined, projectKey: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  return useMutation({
    mutationFn: ({ ruleId, input }: { ruleId: string; input: UpdateRecurringExpenseInput }) =>
      apiRequest<RecurringExpenseDto>(`${recurringUrl(orgSlug!, projectKey!)}/${ruleId}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: invalidate,
  });
}

export function useDeleteRecurringExpense(orgSlug: string | undefined, projectKey: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  return useMutation({
    mutationFn: (ruleId: string) =>
      apiRequest<void>(`${recurringUrl(orgSlug!, projectKey!)}/${ruleId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

function categoriesUrl(orgSlug: string) {
  return `/api/v1/organizations/${orgSlug}/finance/categories`;
}

/** The organization's expense categories in order, archived ones included (the defaults are made on first read). */
export function useFinanceCategories(orgSlug: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...financeKeys.all(orgSlug ?? ''), 'categories'] as const,
    queryFn: () => apiRequest<FinanceCategoryDto[]>(categoriesUrl(orgSlug!)),
    enabled: enabled && Boolean(orgSlug),
  });
}

/** Owner/Admin only. Every change returns the full list; names also show on the overview, so all finance refreshes. */
export function useManageFinanceCategories(orgSlug: string | undefined) {
  const invalidate = useInvalidateFinance(orgSlug);
  const create = useMutation({
    mutationFn: (name: string) =>
      apiRequest<FinanceCategoryDto[]>(categoriesUrl(orgSlug!), { method: 'POST', body: { name } }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; archived?: boolean }) =>
      apiRequest<FinanceCategoryDto[]>(`${categoriesUrl(orgSlug!)}/${id}`, { method: 'PATCH', body: input }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiRequest<FinanceCategoryDto[]>(`${categoriesUrl(orgSlug!)}/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      apiRequest<FinanceCategoryDto[]>(`${categoriesUrl(orgSlug!)}/reorder`, { method: 'POST', body: { ids } }),
    onSuccess: invalidate,
  });
  return { create, update, remove, reorder };
}
