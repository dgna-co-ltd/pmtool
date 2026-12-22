'use client';

import { useTranslations } from 'next-intl';
import { useFinanceOverview } from '@pmtool/api-client';
import { Card, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { CategoryBreakdown, MonthlyChart, NoFinanceAccess, StatCard } from './finance-parts';
import { formatDay, formatVnd, useCanManageFinanceCategories, useFinanceAccess } from './finance-utils';

/** Organization-wide spending across every project the viewer can see. */
export function FinanceOverview({ orgSlug }: { orgSlug: string }) {
  const allowed = useFinanceAccess(orgSlug);
  if (allowed === undefined) return null;
  if (!allowed) return <NoFinanceAccess />;
  return <FinanceOverviewView orgSlug={orgSlug} />;
}

function FinanceOverviewView({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('finance');
  const tStatus = useTranslations('projects.status');
  const { data, isLoading } = useFinanceOverview(orgSlug);
  const canManage = useCanManageFinanceCategories(orgSlug);
  if (isLoading || !data) return null;
  const thisMonth = data.byMonth.at(-1)?.total ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-ink-primary">{t('overview.title')}</h1>
          <p className="text-sm text-ink-secondary">{t('overview.subtitle')}</p>
        </div>
        {canManage && (
          <Link
            href={`/${orgSlug}/settings#finance-categories`}
            className="text-sm font-medium text-action-primary hover:underline"
          >
            {t('categories.manage')}
          </Link>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label={t('total')}
          amount={data.total}
          sub={t('overview.projectCount', { count: data.projects.length })}
        />
        <StatCard
          label={t('thisMonth')}
          amount={thisMonth}
          sub={
            data.recurringMonthly ? t('recurring.perMonthSub', { amount: formatVnd(data.recurringMonthly) }) : undefined
          }
        />
        <StatCard
          label={t('count')}
          amount={String(data.count)}
          sub={
            data.unpaidCount
              ? t('payment.unpaidSub', { count: data.unpaidCount, amount: formatVnd(data.unpaidTotal) })
              : undefined
          }
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <CategoryBreakdown rows={data.byCategory} />
        <MonthlyChart rows={data.byMonth} />
      </div>

      <Card className="mt-6 p-0">
        <h2 className="px-6 pt-5 text-sm font-semibold text-ink-primary">{t('overview.byProject')}</h2>
        {data.projects.length === 0 ? (
          <p className="p-6 text-sm text-ink-secondary">{t('overview.empty')}</p>
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{t('overview.colProject')}</TableHeaderCell>
                <TableHeaderCell>{t('overview.colStatus')}</TableHeaderCell>
                <TableHeaderCell className="text-right">{t('count')}</TableHeaderCell>
                <TableHeaderCell>{t('overview.colLast')}</TableHeaderCell>
                <TableHeaderCell className="text-right">{t('total')}</TableHeaderCell>
                <TableHeaderCell className="text-right">{t('overview.colShare')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.projects.map((p) => (
                <TableRow key={p.projectId}>
                  <TableCell>
                    <Link
                      href={`/${orgSlug}/projects/${p.key}/finance`}
                      className="font-medium text-ink-primary hover:underline"
                    >
                      {p.name}
                    </Link>
                    <span className="ml-2 text-xs text-ink-muted">{p.key}</span>
                  </TableCell>
                  <TableCell className="text-sm text-ink-secondary">{tStatus(p.status)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.count}</TableCell>
                  <TableCell className="tabular-nums text-ink-secondary">
                    {p.lastSpentOn ? formatDay(p.lastSpentOn) : '—'}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                    {formatVnd(p.total)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-ink-secondary">
                    {data.total ? `${Math.round((p.total / data.total) * 100)}%` : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
