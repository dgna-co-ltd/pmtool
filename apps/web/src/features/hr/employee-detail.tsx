'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ApiError, useDeleteEmployee, useOrganizationMembers } from '@pmtool/api-client';
import { Badge, Button, Card, useToast } from '@pmtool/ui';
import { Link, useRouter } from '../../i18n/navigation';
import { UserAvatar } from '../people/user-avatar';
import { EmployeeFormModal } from './employee-form-modal';
import { PersonalInfoCard } from './personal-info-card';
import { PersonChip } from './person-chip';
import { formatDay, STATUS_BADGE, useHr } from './use-hr';

export function EmployeeDetail({ orgSlug, employeeId }: { orgSlug: string; employeeId: string }) {
  const t = useTranslations('hr.detail');
  const tForm = useTranslations('hr.employeeForm');
  const tStatus = useTranslations('hr.status');
  const tContract = useTranslations('hr.contract');
  const locale = useLocale();
  const toast = useToast();
  const router = useRouter();
  const {
    employees,
    departments,
    employeeById,
    departmentById,
    isLoading,
    canManageHr,
    isHrAdmin,
    meId,
  } = useHr(orgSlug);
  const { data: members } = useOrganizationMembers(orgSlug);
  const remove = useDeleteEmployee(orgSlug);
  const [editOpen, setEditOpen] = useState(false);

  if (isLoading) return null;
  const employee = employeeById.get(employeeId);
  if (!employee) return <Card className="p-6 text-sm text-ink-secondary">{t('notFound')}</Card>;

  const isSelf = !!meId && employee.userId === meId;
  const manager = employee.managerId ? employeeById.get(employee.managerId) : undefined;
  const department = employee.departmentId ? departmentById.get(employee.departmentId) : undefined;
  const reports = employees
    .filter((e) => e.managerId === employee.id)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  const heads = departments.filter((d) => d.headId === employee.id);
  const positions = employee.positions.flatMap((p) => {
    const dept = departmentById.get(p.departmentId);
    return dept ? [{ ...p, department: dept }] : [];
  });
  // People who report to this person in one of their secondary positions.
  const concurrentReports = employees
    .flatMap((e) =>
      e.id !== employee.id && e.managerId !== employee.id
        ? e.positions
            .filter((p) => p.managerId === employee.id)
            .map((position) => ({ e, position }))
        : [],
    )
    .filter((r, i, all) => all.findIndex((x) => x.e.id === r.e.id) === i)
    .sort((a, b) => a.e.fullName.localeCompare(b.e.fullName, 'vi'));
  const account = employee.userId ? members?.find((m) => m.userId === employee.userId) : undefined;

  function onDelete() {
    if (!employee || !window.confirm(t('deleteConfirm', { name: employee.fullName }))) return;
    remove.mutate(employee.id, {
      onSuccess: () => {
        toast.success(t('deleted'));
        router.push(`/${orgSlug}/people/employees`);
      },
      onError: (err) => toast.error(err instanceof ApiError ? err.message : String(err)),
    });
  }

  const work: [string, React.ReactNode][] = [
    [tForm('employeeCode'), employee.employeeCode],
    [tForm('jobTitle'), employee.jobTitle],
    [tForm('department'), department?.name],
    [
      tForm('workEmail'),
      employee.workEmail && (
        <a className="hover:underline" href={`mailto:${employee.workEmail}`}>
          {employee.workEmail}
        </a>
      ),
    ],
    [
      tForm('workPhone'),
      employee.workPhone && (
        <a className="hover:underline" href={`tel:${employee.workPhone}`}>
          {employee.workPhone}
        </a>
      ),
    ],
    [tForm('contractType'), employee.contractType && tContract(employee.contractType)],
    [tForm('startDate'), formatDay(employee.startDate, locale)],
    [tForm('endDate'), formatDay(employee.endDate, locale)],
    [t('linkedAccount'), account?.user?.email],
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/${orgSlug}/people/employees`}
        className="text-sm text-ink-secondary hover:text-ink-primary"
      >
        ← {t('back')}
      </Link>

      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar userId={employee.userId} name={employee.fullName} size="lg" />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-ink-primary">{employee.fullName}</h2>
          <p className="text-sm text-ink-secondary">
            {[employee.jobTitle, department?.name].filter(Boolean).join(' · ')}
          </p>
          {positions.length > 0 && (
            <p className="text-sm text-ink-secondary">
              {t('alsoAs')}{' '}
              {positions
                .map((p) => [p.jobTitle, p.department.name].filter(Boolean).join(' · '))
                .join('; ')}
            </p>
          )}
        </div>
        <Badge variant={STATUS_BADGE[employee.status]}>{tStatus(employee.status)}</Badge>
        {canManageHr && (
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              {t('edit')}
            </Button>
            <Button variant="danger" size="sm" onClick={onDelete} disabled={remove.isPending}>
              {t('delete')}
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <h2 className="mb-4 text-sm font-semibold text-ink-primary">{t('work')}</h2>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {work.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-secondary">{label}</dt>
                <dd className="text-sm text-ink-primary">
                  {value || <span className="text-ink-muted">{t('notSet')}</span>}
                </dd>
              </div>
            ))}
          </dl>
          {positions.length > 0 && (
            <section className="mt-5 border-t border-line pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {t('positions')} ({positions.length})
              </h3>
              <ul className="flex flex-col gap-2">
                {positions.map((p) => {
                  const m = p.managerId ? employeeById.get(p.managerId) : undefined;
                  return (
                    <li key={p.id} className="text-sm text-ink-primary">
                      <span className="font-medium">{p.department.name}</span>
                      {p.jobTitle && <span> · {p.jobTitle}</span>}
                      {m && (
                        <span className="text-ink-secondary">
                          {' '}
                          ·{' '}
                          {t.rich('positionManager', {
                            name: m.fullName,
                            link: (chunks) => (
                              <Link
                                href={`/${orgSlug}/people/employees/${m.id}`}
                                className="hover:underline"
                              >
                                {chunks}
                              </Link>
                            ),
                          })}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </Card>

        <Card className="flex flex-col gap-4 p-6">
          <section>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {t('reportsTo')}
            </h2>
            {manager ? (
              <PersonChip orgSlug={orgSlug} employee={manager} />
            ) : (
              <p className="text-sm text-ink-muted">{t('notSet')}</p>
            )}
          </section>
          <section>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {t('directReports')} {reports.length > 0 && `(${reports.length})`}
            </h2>
            {reports.length > 0 ? (
              <div className="flex flex-col gap-0.5">
                {reports.map((r) => (
                  <PersonChip key={r.id} orgSlug={orgSlug} employee={r} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-ink-muted">{t('notSet')}</p>
            )}
          </section>
          {concurrentReports.length > 0 && (
            <section>
              <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {t('concurrentReports')} ({concurrentReports.length})
              </h2>
              <div className="flex flex-col gap-0.5">
                {concurrentReports.map(({ e, position }) => (
                  <PersonChip
                    key={e.id}
                    orgSlug={orgSlug}
                    employee={e}
                    subtitle={[position.jobTitle, departmentById.get(position.departmentId)?.name]
                      .filter(Boolean)
                      .join(' · ')}
                    concurrent
                  />
                ))}
              </div>
            </section>
          )}
          {heads.length > 0 && (
            <section>
              <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {t('headOf')}
              </h2>
              <p className="text-sm text-ink-primary">{heads.map((d) => d.name).join(', ')}</p>
            </section>
          )}
        </Card>
      </div>

      {(isHrAdmin || isSelf) && (
        <PersonalInfoCard orgSlug={orgSlug} employeeId={employee.id} isSelf={isSelf} />
      )}

      <EmployeeFormModal
        orgSlug={orgSlug}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        employee={employee}
      />
    </div>
  );
}
