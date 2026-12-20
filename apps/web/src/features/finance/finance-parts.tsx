'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { ExpenseCategory } from '@pmtool/shared-types';
import { Card } from '@pmtool/ui';
import { formatVnd, formatVndShort } from './finance-utils';

/** Shown instead of any figures to someone without finance access. */
export function NoFinanceAccess() {
  const t = useTranslations('finance');
  return (
    <Card className="p-8 text-center">
      <p className="text-2xl" aria-hidden="true">
        🔒
      </p>
      <h1 className="mt-2 text-base font-semibold text-ink-primary">{t('noAccess.title')}</h1>
      <p className="mt-1 text-sm text-ink-secondary">{t('noAccess.body')}</p>
    </Card>
  );
}

export function StatCard({ label, amount, sub }: { label: string; amount: number | string; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-ink-primary">
        {typeof amount === 'number' ? formatVnd(amount) : amount}
      </p>
      {sub && <p className="mt-0.5 text-xs text-ink-secondary">{sub}</p>}
    </Card>
  );
}

/** Spending per category as labelled horizontal bars, largest first. */
export function CategoryBreakdown({ rows }: { rows: { category: ExpenseCategory; total: number }[] }) {
  const t = useTranslations('finance');
  const sorted = [...rows].filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
  const total = sorted.reduce((s, r) => s + r.total, 0);
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-ink-primary">{t('byCategory')}</h2>
      {sorted.length === 0 ? (
        <p className="mt-2 text-sm text-ink-secondary">{t('noData')}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2.5">
          {sorted.map((r) => {
            const pct = total ? (r.total / total) * 100 : 0;
            return (
              <li key={r.category}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-ink-primary">{t(`category.${r.category}`)}</span>
                  <span className="tabular-nums text-ink-secondary">
                    {formatVnd(r.total)} · {Math.round(pct)}%
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-surface-subtle" aria-hidden="true">
                  <div className="h-2 rounded-full bg-action-primary" style={{ width: `${Math.max(pct, 1)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Spending per month as a small column chart; each column carries its exact figure for screen readers and on hover. */
export function MonthlyChart({ rows }: { rows: { month: string; total: number }[] }) {
  const t = useTranslations('finance');
  const locale = useLocale();
  const max = Math.max(...rows.map((r) => r.total), 0);
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-ink-primary">{t('byMonth')}</h2>
      {max === 0 ? (
        <p className="mt-2 text-sm text-ink-secondary">{t('noData')}</p>
      ) : (
        <ol className="mt-3 flex h-40 items-end gap-1.5" aria-label={t('byMonth')}>
          {rows.map((r) => {
            const [y, m] = r.month.split('-');
            const label = `${m}/${y}`;
            return (
              <li
                key={r.month}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                title={`${label}: ${formatVnd(r.total)}`}
              >
                <span className="sr-only">{`${label}: ${formatVnd(r.total)}`}</span>
                {r.total > 0 && (
                  <span aria-hidden="true" className="whitespace-nowrap text-[10px] tabular-nums text-ink-muted">
                    {formatVndShort(r.total, locale)}
                  </span>
                )}
                <div
                  aria-hidden="true"
                  className="w-full rounded-t bg-action-primary/80"
                  style={{ height: `${r.total ? Math.max((r.total / max) * 100, 2) : 0}%` }}
                />
                <span aria-hidden="true" className="text-[10px] text-ink-muted">
                  {m}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
