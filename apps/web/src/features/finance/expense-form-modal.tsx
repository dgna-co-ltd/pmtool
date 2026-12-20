'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, useCreateExpense, useUpdateExpense } from '@pmtool/api-client';
import { EXPENSE_CATEGORIES, type ExpenseCategory, type ExpenseDto } from '@pmtool/shared-types';
import { Button, FormField, Input, Modal, Select } from '@pmtool/ui';
import { formatVnd, parseVnd } from './finance-utils';

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Records a new expense, or edits `expense` when given. */
export function ExpenseFormModal({
  orgSlug,
  projectKey,
  open,
  onClose,
  expense,
}: {
  orgSlug: string;
  projectKey: string;
  open: boolean;
  onClose: () => void;
  expense?: ExpenseDto;
}) {
  const t = useTranslations('finance.form');
  const tCat = useTranslations('finance.category');
  const create = useCreateExpense(orgSlug, projectKey);
  const update = useUpdateExpense(orgSlug, projectKey);
  const [spentOn, setSpentOn] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('OTHER');
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [vendor, setVendor] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSpentOn(expense?.spentOn ?? todayKey());
    setCategory(expense?.category ?? 'OTHER');
    setDescription(expense?.description ?? '');
    setAmountText(expense ? new Intl.NumberFormat('vi-VN').format(expense.amount) : '');
    setVendor(expense?.vendor ?? '');
    setReference(expense?.reference ?? '');
    setNote(expense?.note ?? '');
    setError(null);
  }, [open, expense]);

  const amount = parseVnd(amountText);
  const pending = create.isPending || update.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return setError(t('descriptionRequired'));
    if (!amount || amount <= 0) return setError(t('amountRequired'));
    if (amount > 999_999_999_999) return setError(t('amountTooLarge'));
    setError(null);
    const done = {
      onSuccess: onClose,
      onError: (err: Error) => setError(err instanceof ApiError ? err.message : t('error')),
    };
    if (expense) {
      update.mutate(
        {
          expenseId: expense.id,
          input: { spentOn, category, description: description.trim(), amount, vendor, reference, note },
        },
        done,
      );
    } else {
      create.mutate(
        {
          spentOn,
          category,
          description: description.trim(),
          amount,
          vendor: vendor || undefined,
          reference: reference || undefined,
          note: note || undefined,
        },
        done,
      );
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={expense ? t('editTitle') : t('createTitle')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('spentOn')} htmlFor="expense-date">
            <Input
              id="expense-date"
              type="date"
              required
              value={spentOn}
              onChange={(e) => setSpentOn(e.target.value)}
            />
          </FormField>
          <FormField label={t('category')} htmlFor="expense-category">
            <Select
              id="expense-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tCat(c)}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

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

        <FormField label={t('amount')} htmlFor="expense-amount" hint={amount ? formatVnd(amount) : t('amountHint')}>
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
          <FormField label={t('vendor')} htmlFor="expense-vendor">
            <Input id="expense-vendor" maxLength={200} value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </FormField>
          <FormField label={t('reference')} htmlFor="expense-reference">
            <Input
              id="expense-reference"
              maxLength={100}
              value={reference}
              placeholder={t('referencePlaceholder')}
              onChange={(e) => setReference(e.target.value)}
            />
          </FormField>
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
            {expense ? t('save') : t('submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
