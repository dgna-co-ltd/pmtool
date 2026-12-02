'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { EmployeeDto } from '@pmtool/shared-types';
import { Card } from '@pmtool/ui';
import {
  buildDepartmentTree,
  buildReportingTree,
  type DepartmentNode,
  type PersonNode,
} from './org-chart';
import { PersonChip } from './person-chip';
import { useHr } from './use-hr';

type Mode = 'department' | 'manager';

export function OrgChartView({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('hr.chart');
  const { employees, departments, departmentById, isLoading, canManageHr } = useHr(orgSlug);
  const [mode, setMode] = useState<Mode>('department');
  const [showFormer, setShowFormer] = useState(false);

  const people = useMemo(
    () => (showFormer ? employees : employees.filter((e) => e.status !== 'TERMINATED')),
    [employees, showFormer],
  );
  const departmentTree = useMemo(
    () => buildDepartmentTree(departments, people),
    [departments, people],
  );
  const reportingTree = useMemo(() => buildReportingTree(people), [people]);

  if (isLoading) return null;

  if (departments.length === 0 && employees.length === 0) {
    return (
      <Card className="p-6 text-sm text-ink-secondary">
        <p>{t('empty')}</p>
        {canManageHr && <p className="mt-1">{t('emptyAdminHint')}</p>}
      </Card>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div
          role="radiogroup"
          aria-label={t('byDepartment')}
          className="inline-flex rounded-md border border-line p-0.5"
        >
          {(['department', 'manager'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={
                mode === m
                  ? 'rounded px-3 py-1.5 text-sm font-medium bg-action-primary text-ink-on-primary'
                  : 'rounded px-3 py-1.5 text-sm font-medium text-ink-secondary hover:text-ink-primary'
              }
            >
              {m === 'department' ? t('byDepartment') : t('byManager')}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-secondary">
          <input
            type="checkbox"
            checked={showFormer}
            onChange={(e) => setShowFormer(e.target.checked)}
          />
          {t('showFormer')}
        </label>
      </div>

      <div className="overflow-x-auto pb-4">
        <div className="mx-auto w-max min-w-full">
          {mode === 'department' ? (
            <ul className="org-tree">
              {departmentTree.roots.map((node) => (
                <DepartmentBranch key={node.department.id} orgSlug={orgSlug} node={node} />
              ))}
            </ul>
          ) : (
            <ul className="org-tree">
              {reportingTree.map((node) => (
                <PersonBranch
                  key={node.employee.id}
                  orgSlug={orgSlug}
                  node={node}
                  departmentName={(e) =>
                    e.departmentId ? departmentById.get(e.departmentId)?.name : undefined
                  }
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      {mode === 'department' && departmentTree.unassigned.length > 0 && (
        <Card className="mt-6 p-4">
          <h2 className="mb-2 text-sm font-semibold text-ink-primary">
            {t('unassigned')}{' '}
            <span className="font-normal text-ink-muted">
              · {t('people', { count: departmentTree.unassigned.length })}
            </span>
          </h2>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-4">
            {departmentTree.unassigned.map((e) => (
              <PersonChip key={e.id} orgSlug={orgSlug} employee={e} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function DepartmentBranch({ orgSlug, node }: { orgSlug: string; node: DepartmentNode }) {
  const t = useTranslations('hr.chart');
  const [open, setOpen] = useState(false);
  const others = node.members.filter((m) => m.id !== node.head?.id);
  const secondary = node.secondary.filter((s) => s.employee.id !== node.head?.id);
  const headPosition = node.secondary.find((s) => s.employee.id === node.head?.id)?.position;
  const hidden = others.length + secondary.length;
  return (
    <li>
      <Card className="w-60 p-3 text-left">
        <div className="flex items-baseline justify-between gap-2">
          <h3
            className="truncate text-sm font-semibold text-ink-primary"
            title={node.department.name}
          >
            {node.department.name}
          </h3>
          {node.department.code && (
            <span className="shrink-0 font-mono text-[11px] font-semibold text-ink-muted">
              {node.department.code}
            </span>
          )}
        </div>
        <div className="mt-2 border-t border-line pt-2">
          {node.head ? (
            <PersonChip
              orgSlug={orgSlug}
              employee={node.head}
              concurrent={!!headPosition}
              subtitle={headPosition ? headPosition.jobTitle : undefined}
            />
          ) : (
            <p className="p-1 text-xs italic text-ink-muted">{t('noHead')}</p>
          )}
        </div>
        <div className="mt-1 flex items-center justify-between text-xs text-ink-secondary">
          <span>{t('people', { count: node.total })}</span>
          {hidden > 0 && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="font-medium text-action-primary hover:underline"
            >
              {open ? t('collapse') : `${t('expand')} (${hidden})`}
            </button>
          )}
        </div>
        {open && (
          <div className="mt-2 flex max-h-64 flex-col gap-0.5 overflow-y-auto border-t border-line pt-2">
            {others.map((e) => (
              <PersonChip key={e.id} orgSlug={orgSlug} employee={e} />
            ))}
            {secondary.map(({ employee, position }) => (
              <PersonChip
                key={`${employee.id}:${position.id}`}
                orgSlug={orgSlug}
                employee={employee}
                subtitle={position.jobTitle}
                concurrent
              />
            ))}
          </div>
        )}
      </Card>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <DepartmentBranch key={child.department.id} orgSlug={orgSlug} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

function PersonBranch({
  orgSlug,
  node,
  departmentName,
}: {
  orgSlug: string;
  node: PersonNode;
  departmentName: (e: EmployeeDto) => string | undefined;
}) {
  const t = useTranslations('hr.chart');
  const e = node.employee;
  const dept = departmentName(e);
  return (
    <li>
      <Card className="w-56 p-2 text-left">
        <PersonChip orgSlug={orgSlug} employee={e} />
        {(dept || node.reports.length + node.concurrent.length > 0) && (
          <p className="truncate px-1 text-xs text-ink-muted">
            {[
              dept,
              node.reports.length + node.concurrent.length > 0
                ? t('directReports', { count: node.reports.length + node.concurrent.length })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </Card>
      {node.reports.length + node.concurrent.length > 0 && (
        <ul>
          {node.reports.map((r) => (
            <PersonBranch
              key={r.employee.id}
              orgSlug={orgSlug}
              node={r}
              departmentName={departmentName}
            />
          ))}
          {node.concurrent.map(({ employee, position }) => (
            <li key={`${employee.id}:${position.id}`}>
              <Card className="w-56 border-dashed p-2 text-left">
                <PersonChip
                  orgSlug={orgSlug}
                  employee={employee}
                  subtitle={position.jobTitle}
                  concurrent
                />
                {departmentName({ ...employee, departmentId: position.departmentId }) && (
                  <p className="truncate px-1 text-xs text-ink-muted">
                    {departmentName({ ...employee, departmentId: position.departmentId })}
                  </p>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
