'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  useDeleteExpense,
  useDeleteRecurringExpense,
  useOrganizationMembers,
  useProjectExpenses,
  useRecurringExpenses,
  useUpdateExpense,
  useUpdateRecurringExpense,
} from '@pmtool/api-client';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpensePaymentStatus,
  type ExpenseDto,
  type RecurringExpenseDto,
} from '@pmtool/shared-types';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  useToast,
} from '@pmtool/ui';
import { fold } from '../command-palette/filter';
import { downloadFile } from '../../lib/download-json';
import { ExpenseFormModal } from './expense-form-modal';
import { CategoryBreakdown, MonthlyChart, NoFinanceAccess, StatCard } from './finance-parts';
import { expensesCsv, formatDay, formatVnd, useFinanceAccess } from './finance-utils';

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The actual spending recorded on one project. Only for owners, admins and members granted finance access. */
export function ProjectFinance({ orgSlug, projectKey }: { orgSlug: string; projectKey: string }) {
  const allowed = useFinanceAccess(orgSlug);
  if (allowed === undefined) return null;
  if (!allowed) return <NoFinanceAccess />;
  return <ProjectFinanceView orgSlug={orgSlug} projectKey={projectKey} />;
}

function ProjectFinanceView({ orgSlug, projectKey }: { orgSlug: string; projectKey: string }) {
  const t = useTranslations('finance');
  const tCat = useTranslations('finance.category');
  const tPay = useTranslations('finance.payment');
  const toast = useToast();
  const { data: expenses, isLoading } = useProjectExpenses(orgSlug, projectKey);
  const { data: members } = useOrganizationMembers(orgSlug);
  const remove = useDeleteExpense(orgSlug, projectKey);
  const updateExpense = useUpdateExpense(orgSlug, projectKey);
  const [category, setCategory] = useState<ExpenseCategory | ''>('');
  const [payment, setPayment] = useState<ExpensePaymentStatus | ''>('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<ExpenseDto | undefined>();
  const [editingRule, setEditingRule] = useState<RecurringExpenseDto | undefined>();
  const { data: rules } = useRecurringExpenses(orgSlug, projectKey);
  const recurringMonthly = (rules ?? []).filter((r) => r.status === 'ACTIVE').reduce((s, r) => s + r.amount, 0);
  const [formOpen, setFormOpen] = useState(false);

  const all = useMemo(() => expenses ?? [], [expenses]);
  const names = useMemo(() => new Map((members ?? []).map((m) => [m.userId, m.user?.fullName ?? ''])), [members]);

  const thisMonth = monthKey(new Date());
  const total = all.reduce((s, e) => s + e.amount, 0);
  const unpaid = all.filter((e) => e.paymentStatus === 'UNPAID');
  const unpaidTotal = unpaid.reduce((s, e) => s + e.amount, 0);
  const monthTotal = all.filter((e) => e.spentOn.startsWith(thisMonth)).reduce((s, e) => s + e.amount, 0);
  const byCategory = EXPENSE_CATEGORIES.map((c) => ({
    category: c,
    total: all.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0),
  }));
  const byMonth = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 12 }, (_, i) => {
      const month = monthKey(new Date(now.getFullYear(), now.getMonth() - 11 + i, 1));
      return { month, total: all.filter((e) => e.spentOn.startsWith(month)).reduce((s, e) => s + e.amount, 0) };
    });
  }, [all]);

  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return all.filter((e) => {
      if (category && e.category !== category) return false;
      if (payment && e.paymentStatus !== payment) return false;
      const text = fold(`${e.description} ${e.vendor ?? ''} ${e.reference ?? ''} ${e.note ?? ''}`);
      return words.every((w) => text.includes(w));
    });
  }, [all, category, payment, query]);
  const shownTotal = shown.reduce((s, e) => s + e.amount, 0);
  const filtered = Boolean(category || payment || query.trim());

  const openCreate = () => {
    setEditing(undefined);
    setEditingRule(undefined);
    setFormOpen(true);
  };
  const exportCsv = () => {
    const csv = expensesCsv(
      shown,
      [
        'spentOn',
        'category',
        'description',
        'amount',
        'paymentStatus',
        'paymentMethod',
        'vendor',
        'reference',
        'note',
      ].map((h) => t(`csv.${h}`)),
      (c) => tCat(c),
      (e) => [tPay(e.paymentStatus), e.paymentMethod ? tPay(`methods.${e.paymentMethod}`) : ''],
    );
    downloadFile(`chi-phi-${projectKey}-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-ink-primary">{t('project.title')}</h1>
          <p className="text-sm text-ink-secondary">{t('project.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={exportCsv} disabled={shown.length === 0}>
            {t('exportCsv')}
          </Button>
          <Button onClick={openCreate}>{t('project.create')}</Button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label={t('total')} amount={total} />
        <StatCard
          label={t('thisMonth')}
          amount={monthTotal}
          sub={recurringMonthly ? t('recurring.perMonthSub', { amount: formatVnd(recurringMonthly) }) : undefined}
        />
        <StatCard
          label={t('count')}
          amount={String(all.length)}
          sub={unpaid.length ? tPay('unpaidSub', { count: unpaid.length, amount: formatVnd(unpaidTotal) }) : undefined}
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <CategoryBreakdown rows={byCategory} />
        <MonthlyChart rows={byMonth} />
      </div>

      {rules && rules.length > 0 && (
        <RecurringCard
          orgSlug={orgSlug}
          projectKey={projectKey}
          rules={rules}
          onEdit={(r) => {
            setEditing(undefined);
            setEditingRule(r);
            setFormOpen(true);
          }}
        />
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Select
          aria-label={t('filterCategory')}
          value={category}
          onChange={(e) => setCategory(e.target.value as ExpenseCategory | '')}
          className="w-48"
        >
          <option value="">{t('allCategories')}</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {tCat(c)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={tPay('filter')}
          value={payment}
          onChange={(e) => setPayment(e.target.value as ExpensePaymentStatus | '')}
          className="w-44"
        >
          <option value="">{tPay('all')}</option>
          <option value="UNPAID">{tPay('UNPAID')}</option>
          <option value="PAID">{tPay('PAID')}</option>
        </Select>
        <Input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full sm:w-64"
        />
        {filtered && (
          <span className="text-sm text-ink-secondary sm:ml-auto">
            {t('filteredTotal', { count: shown.length })}{' '}
            <strong className="tabular-nums text-ink-primary">{formatVnd(shownTotal)}</strong>
          </span>
        )}
      </div>

      <Card className="mt-3 p-0">
        {isLoading ? null : shown.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-secondary">{all.length === 0 ? t('empty') : t('noMatch')}</p>
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{t('col.date')}</TableHeaderCell>
                <TableHeaderCell>{t('col.category')}</TableHeaderCell>
                <TableHeaderCell>{t('col.description')}</TableHeaderCell>
                <TableHeaderCell className="text-right">{t('col.amount')}</TableHeaderCell>
                <TableHeaderCell>{t('col.recordedBy')}</TableHeaderCell>
                <TableHeaderCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">{formatDay(e.spentOn)}</TableCell>
                  <TableCell>
                    <Badge variant="neutral">{tCat(e.category)}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="font-medium text-ink-primary">{e.description}</span>
                    {e.recurringExpenseId && (
                      <Badge variant="info" className="ml-2" title={t('recurring.badgeHint')}>
                        🔁 {t('recurring.badge')}
                      </Badge>
                    )}
                    {(e.vendor || e.reference || e.paymentMethod) && (
                      <span className="block text-xs text-ink-muted">
                        {[
                          e.vendor,
                          e.reference && `${t('referenceShort')} ${e.reference}`,
                          e.paymentMethod && tPay(`methods.${e.paymentMethod}`),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                    {e.note && <span className="block whitespace-pre-line text-xs text-ink-secondary">{e.note}</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                    {formatVnd(e.amount)}
                    <PaymentToggle
                      status={e.paymentStatus}
                      label={e.description}
                      disabled={updateExpense.isPending}
                      onToggle={() =>
                        updateExpense.mutate(
                          {
                            expenseId: e.id,
                            input: { paymentStatus: e.paymentStatus === 'PAID' ? 'UNPAID' : 'PAID' },
                          },
                          { onError: () => toast.error(t('form.error')) },
                        )
                      }
                    />
                  </TableCell>
                  <TableCell className="text-sm text-ink-secondary">{names.get(e.createdById) || '—'}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${t('edit')}: ${e.description}`}
                        onClick={() => {
                          setEditingRule(undefined);
                          setEditing(e);
                          setFormOpen(true);
                        }}
                      >
                        {t('edit')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${t('delete')}: ${e.description}`}
                        disabled={remove.isPending}
                        onClick={() => {
                          if (!window.confirm(t('deleteConfirm', { description: e.description }))) return;
                          remove.mutate(e.id, {
                            onSuccess: () => toast.success(t('deleted')),
                            onError: () => toast.error(t('form.error')),
                          });
                        }}
                      >
                        {t('delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <ExpenseFormModal
        orgSlug={orgSlug}
        projectKey={projectKey}
        open={formOpen}
        onClose={() => setFormOpen(false)}
        expense={editing}
        rule={editingRule}
      />
    </div>
  );
}

/** A dot and a short word under the amount; clicking flips paid ⇄ unpaid. */
function PaymentToggle({
  status,
  label,
  disabled,
  onToggle,
}: {
  status: ExpensePaymentStatus;
  label: string;
  disabled: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations('finance.payment');
  const paid = status === 'PAID';
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      title={paid ? t('markUnpaid') : t('markPaid')}
      aria-label={`${paid ? t('markUnpaid') : t('markPaid')}: ${label}`}
      className={`mt-0.5 flex w-full items-center justify-end gap-1.5 text-xs font-normal hover:underline disabled:opacity-60 ${
        paid ? 'text-ink-muted' : 'text-warning'
      }`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${paid ? 'bg-success' : 'bg-warning'}`} />
      {t(paid ? 'paidShort' : 'unpaidShort')}
    </button>
  );
}

function RecurringCard({
  orgSlug,
  projectKey,
  rules,
  onEdit,
}: {
  orgSlug: string;
  projectKey: string;
  rules: RecurringExpenseDto[];
  onEdit: (rule: RecurringExpenseDto) => void;
}) {
  const t = useTranslations('finance.recurring');
  const tCat = useTranslations('finance.category');
  const toast = useToast();
  const update = useUpdateRecurringExpense(orgSlug, projectKey);
  const remove = useDeleteRecurringExpense(orgSlug, projectKey);
  const variant = { ACTIVE: 'success', PAUSED: 'warning', ENDED: 'neutral' } as const;

  return (
    <Card className="mt-3 p-0">
      <h2 className="px-6 pt-5 text-sm font-semibold text-ink-primary">
        🔁 {t('title')} ({rules.length})
      </h2>
      <p className="px-6 text-xs text-ink-secondary">{t('subtitle')}</p>
      <ul className="mt-3 divide-y divide-line">
        {rules.map((r) => (
          <li key={r.id} aria-label={r.description} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3">
            <div className="min-w-0 flex-1">
              <span className="font-medium text-ink-primary">{r.description}</span>
              <Badge variant="neutral" className="ml-2">
                {tCat(r.category)}
              </Badge>
              <Badge variant={variant[r.status]} className="ml-1">
                {t(`status.${r.status}`)}
              </Badge>
              <span className="block text-xs text-ink-muted">
                {[
                  t('day', { day: r.dayOfMonth }),
                  r.endOn ? t('until', { date: formatDay(r.endOn) }) : t('noEnd'),
                  r.status === 'ACTIVE' ? t('next', { date: formatDay(r.nextOn) }) : null,
                  r.vendor,
                  t('written', { count: r.writtenCount, total: formatVnd(r.writtenTotal) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-ink-primary">
              {t('perMonth', { amount: formatVnd(r.amount) })}
            </span>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" aria-label={`${t('edit')}: ${r.description}`} onClick={() => onEdit(r)}>
                {t('edit')}
              </Button>
              {r.status !== 'ENDED' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={update.isPending}
                  aria-label={`${r.status === 'PAUSED' ? t('resume') : t('pause')}: ${r.description}`}
                  onClick={() =>
                    update.mutate(
                      { ruleId: r.id, input: { paused: !(r.status === 'PAUSED') } },
                      {
                        onSuccess: () => toast.success(r.status === 'PAUSED' ? t('resumed') : t('pausedToast')),
                        onError: () => toast.error(t('error')),
                      },
                    )
                  }
                >
                  {r.status === 'PAUSED' ? t('resume') : t('pause')}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={remove.isPending}
                aria-label={`${t('delete')}: ${r.description}`}
                onClick={() => {
                  if (!window.confirm(t('deleteConfirm', { description: r.description }))) return;
                  remove.mutate(r.id, {
                    onSuccess: () => toast.success(t('deleted')),
                    onError: () => toast.error(t('error')),
                  });
                }}
              >
                {t('delete')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
