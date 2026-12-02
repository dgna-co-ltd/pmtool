'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { EMPLOYMENT_STATUSES, type EmploymentStatus } from '@pmtool/shared-types';
import { ApiError, useSyncEmployeesFromMembers } from '@pmtool/api-client';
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
import { Link } from '../../i18n/navigation';
import { UserAvatar } from '../people/user-avatar';
import { EmployeeFormModal } from './employee-form-modal';
import { departmentOptions } from './org-chart';
import { STATUS_BADGE, useHr } from './use-hr';

const normalize = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

export function EmployeeList({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('hr.employees');
  const tStatus = useTranslations('hr.status');
  const toast = useToast();
  const { employees, departments, employeeById, departmentById, isLoading, canManageHr } =
    useHr(orgSlug);
  const sync = useSyncEmployeesFromMembers(orgSlug);
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState<EmploymentStatus | ''>('');
  const [createOpen, setCreateOpen] = useState(false);

  const deptOptions = useMemo(() => departmentOptions(departments), [departments]);
  const rows = useMemo(() => {
    const q = normalize(query.trim());
    return employees.filter((e) => {
      if (status && e.status !== status) return false;
      if (department === '-') {
        if (e.departmentId !== null) return false;
      } else if (
        department &&
        e.departmentId !== department &&
        !e.positions.some((p) => p.departmentId === department)
      )
        return false;
      if (!q) return true;
      return [
        e.fullName,
        e.employeeCode,
        e.jobTitle,
        e.workEmail,
        ...e.positions.map((p) => p.jobTitle),
      ].some((v) => v && normalize(v).includes(q));
    });
  }, [employees, query, department, status]);

  function runSync() {
    sync.mutate(undefined, {
      onSuccess: ({ created }) => toast.success(t('synced', { count: created })),
      onError: (err) => toast.error(err instanceof ApiError ? err.message : String(err)),
    });
  }

  if (isLoading) return null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('search')}
          placeholder={t('search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full sm:w-72"
        />
        <Select
          aria-label={t('allDepartments')}
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className="w-auto"
        >
          <option value="">{t('allDepartments')}</option>
          <option value="-">{t('noDepartment')}</option>
          {deptOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {'  '.repeat(d.depth)}
              {d.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t('allStatuses')}
          value={status}
          onChange={(e) => setStatus(e.target.value as EmploymentStatus | '')}
          className="w-auto"
        >
          <option value="">{t('allStatuses')}</option>
          {EMPLOYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {tStatus(s)}
            </option>
          ))}
        </Select>
        {canManageHr && (
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={runSync} disabled={sync.isPending}>
              {t('sync')}
            </Button>
            <Button onClick={() => setCreateOpen(true)}>{t('add')}</Button>
          </div>
        )}
      </div>

      <Card>
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-ink-secondary">
            {employees.length === 0 ? t('empty') : t('noMatch')}
          </p>
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{t('col.name')}</TableHeaderCell>
                <TableHeaderCell>{t('col.code')}</TableHeaderCell>
                <TableHeaderCell>{t('col.title')}</TableHeaderCell>
                <TableHeaderCell>{t('col.department')}</TableHeaderCell>
                <TableHeaderCell>{t('col.manager')}</TableHeaderCell>
                <TableHeaderCell>{t('col.status')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <Link
                      href={`/${orgSlug}/people/employees/${e.id}`}
                      className="flex items-center gap-2 font-medium text-ink-primary hover:underline"
                    >
                      <UserAvatar userId={e.userId} name={e.fullName} size="sm" />
                      {e.fullName}
                      {e.userId && (
                        <span
                          title={t('hasAccount')}
                          aria-label={t('hasAccount')}
                          className="text-xs text-ink-muted"
                        >
                          ●
                        </span>
                      )}
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{e.employeeCode ?? ''}</TableCell>
                  <TableCell>{e.jobTitle ?? ''}</TableCell>
                  <TableCell>
                    {e.departmentId ? (departmentById.get(e.departmentId)?.name ?? '') : ''}
                    {e.positions.map((p) => {
                      const name = departmentById.get(p.departmentId)?.name;
                      return name ? (
                        <span key={p.id} className="block text-xs text-ink-muted">
                          {t('concurrentIn', { department: name })}
                        </span>
                      ) : null;
                    })}
                  </TableCell>
                  <TableCell>
                    {e.managerId ? (employeeById.get(e.managerId)?.fullName ?? '') : ''}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE[e.status]}>{tStatus(e.status)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <EmployeeFormModal orgSlug={orgSlug} open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
