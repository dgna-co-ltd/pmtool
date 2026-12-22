'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ApiError,
  useCreateExpense,
  useCreateRecurringExpense,
  useUpdateExpense,
  useUpdateRecurringExpense,
} from '@pmtool/api-client';
import {
  PAYMENT_METHODS,
  type ExpensePaymentStatus,
  type PaymentMethod,
  type ExpenseDto,
  type RecurringExpenseDto,
} from '@pmtool/shared-types';
import { Button, FormField, Input, Modal, Select } from '@pmtool/ui';
import { formatDay, formatVnd, parseVnd, useCategories } from './finance-utils';

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Records a new expense (once, or repeated every month), edits `expense`, or edits the monthly recurring
 * expense `rule` — whichever is given.
 */
export function ExpenseFormModal({
  orgSlug,
  projectKey,
  open,
  onClose,
  expense,
  rule,
}: {
  orgSlug: string;
  projectKey: string;
  open: boolean;
  onClose: () => void;
  expense?: ExpenseDto;
  rule?: RecurringExpenseDto;
}) {
  const t = useTranslations('finance.form');
  const { categories } = useCategories(orgSlug);
  const tPay = useTranslations('finance.payment');
  const create = useCreateExpense(orgSlug, projectKey);
  const update = useUpdateExpense(orgSlug, projectKey);
  const createRule = useCreateRecurringExpense(orgSlug, projectKey);
  const updateRule = useUpdateRecurringExpense(orgSlug, projectKey);
  const [spentOn, setSpentOn] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [vendor, setVendor] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<ExpensePaymentStatus>('PAID');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const [monthly, setMonthly] = useState(false);
  const [endOn, setEndOn] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const source = expense ?? rule;
    setSpentOn(expense?.spentOn ?? todayKey());
    setCategoryId(source?.categoryId ?? '');
    setDescription(source?.description ?? '');
    setAmountText(source ? new Intl.NumberFormat('vi-VN').format(source.amount) : '');
    setVendor(source?.vendor ?? '');
    setReference(expense?.reference ?? '');
    setNote(source?.note ?? '');
    setPaymentStatus(expense?.paymentStatus ?? 'PAID');
    setPaymentMethod(source?.paymentMethod ?? '');
    setMonthly(Boolean(rule));
    setEndOn(rule?.endOn ?? '');
    setError(null);
  }, [open, expense, rule]);

  // Archived categories are not offered, except the one the record already has.
  const choices = categories.filter((c) => !c.archived || c.id === (expense ?? rule)?.categoryId);
  // A new expense starts in "Khác" when the organization still has it, else the first category.
  const category = categoryId || (choices.find((c) => c.name === 'Khác') ?? choices[0])?.id || '';
  const amount = parseVnd(amountText);
  const pending = create.isPending || update.isPending || createRule.isPending || updateRule.isPending;
  const creating = !expense && !rule;
  const startDay = Number(spentOn.slice(8, 10)) || 1;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!category) return setError(t('categoryRequired'));
    if (!description.trim()) return setError(t('descriptionRequired'));
    if (!amount || amount <= 0) return setError(t('amountRequired'));
    if (amount > 999_999_999_999) return setError(t('amountTooLarge'));
    if (monthly && endOn && endOn < (rule?.startOn ?? spentOn)) return setError(t('endBeforeStart'));
    setError(null);
    const done = {
      onSuccess: onClose,
      onError: (err: Error) => setError(err instanceof ApiError ? err.message : t('error')),
    };
    if (rule) {
      updateRule.mutate(
        {
          ruleId: rule.id,
          input: {
            categoryId: category,
            description: description.trim(),
            amount,
            vendor,
            note,
            endOn: endOn || null,
            paymentMethod: paymentMethod || null,
          },
        },
        done,
      );
    } else if (monthly) {
      createRule.mutate(
        {
          startOn: spentOn,
          endOn: endOn || undefined,
          categoryId: category,
          description: description.trim(),
          amount,
          vendor: vendor || undefined,
          note: note || undefined,
          paymentMethod: paymentMethod || undefined,
        },
        done,
      );
    } else if (expense) {
      update.mutate(
        {
          expenseId: expense.id,
          input: {
            spentOn,
            categoryId: category,
            description: description.trim(),
            amount,
            vendor,
            reference,
            note,
            paymentStatus,
            paymentMethod: paymentMethod || null,
          },
        },
        done,
      );
    } else {
      create.mutate(
        {
          spentOn,
          categoryId: category,
          description: description.trim(),
          amount,
          vendor: vendor || undefined,
          reference: reference || undefined,
          note: note || undefined,
          paymentStatus,
          paymentMethod: paymentMethod || undefined,
        },
        done,
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={rule ? t('editRuleTitle') : expense ? t('editTitle') : t('createTitle')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {rule ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink-primary">{t('schedule')}</span>
              <p className="py-2 text-sm text-ink-secondary">
                {t('scheduleText', { day: rule.dayOfMonth, start: formatDay(rule.startOn) })}
              </p>
            </div>
          ) : (
            <FormField label={monthly ? t('startOn') : t('spentOn')} htmlFor="expense-date">
              <Input
                id="expense-date"
                type="date"
                required
                value={spentOn}
                onChange={(e) => setSpentOn(e.target.value)}
              />
            </FormField>
          )}
          <FormField label={t('category')} htmlFor="expense-category">
            <Select id="expense-category" value={category} onChange={(e) => setCategoryId(e.target.value)}>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        {creating && (
          <div className="rounded-md border border-line p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-ink-primary">
              <input
                type="checkbox"
                className="h-4 w-4 accent-action-primary"
                checked={monthly}
                onChange={(e) => setMonthly(e.target.checked)}
              />
              {t('monthly')}
            </label>
            {monthly && <p className="mt-1 text-xs text-ink-secondary">{t('monthlyHint', { day: startDay })}</p>}
          </div>
        )}

        {monthly && (
          <FormField label={t('endOn')} htmlFor="expense-end" hint={t('endOnHint')}>
            <Input id="expense-end" type="date" value={endOn} onChange={(e) => setEndOn(e.target.value)} />
          </FormField>
        )}

        <FormField label={t('description')} htmlFor="expense-description">
          <Input
            id="expense-description"
            autoFocus
            maxLength={300}
            value={description}
            placeholder={t('descriptionPlaceholder')}
            onChange={(e) => setDescription(e.target.value)}
          />
        </FormField>

        <FormField
          label={monthly ? t('amountMonthly') : t('amount')}
          htmlFor="expense-amount"
          hint={amount ? formatVnd(amount) : t('amountHint')}
        >
          <Input
            id="expense-amount"
            inputMode="numeric"
            value={amountText}
            placeholder="0"
            onChange={(e) => {
              const n = parseVnd(e.target.value);
              setAmountText(n === undefined ? '' : new Intl.NumberFormat('vi-VN').format(n));
            }}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Each month's expense is written unpaid, so a recurring expense only carries the method. */}
          {!monthly && (
            <FormField label={tPay('status')} htmlFor="expense-payment-status">
              <Select
                id="expense-payment-status"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as ExpensePaymentStatus)}
              >
                <option value="PAID">{tPay('PAID')}</option>
                <option value="UNPAID">{tPay('UNPAID')}</option>
              </Select>
            </FormField>
          )}
          <FormField
            label={tPay('method')}
            htmlFor="expense-payment-method"
            hint={monthly ? tPay('monthlyHint') : undefined}
          >
            <Select
              id="expense-payment-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod | '')}
            >
              <option value="">{tPay('methodNone')}</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {tPay(`methods.${m}`)}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('vendor')} htmlFor="expense-vendor">
            <Input id="expense-vendor" maxLength={200} value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </FormField>
          {/* Each month's invoice has its own number, so a recurring expense carries none. */}
          {!monthly && (
            <FormField label={t('reference')} htmlFor="expense-reference">
              <Input
                id="expense-reference"
                maxLength={100}
                value={reference}
                placeholder={t('referencePlaceholder')}
                onChange={(e) => setReference(e.target.value)}
              />
            </FormField>
          )}
        </div>

        <FormField label={t('note')} htmlFor="expense-note">
          <textarea
            id="expense-note"
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </FormField>

        {rule && <p className="text-xs text-ink-secondary">{t('ruleEditNote')}</p>}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={pending}>
            {expense || rule ? t('save') : monthly ? t('submitMonthly') : t('submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
