'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  CONTRACT_TYPES,
  EMPLOYMENT_STATUSES,
  MAX_SECONDARY_POSITIONS,
  type ContractType,
  type EmployeeDto,
  type EmploymentStatus,
} from '@pmtool/shared-types';
import {
  ApiError,
  useCreateEmployee,
  useOrganizationMembers,
  useUpdateEmployee,
} from '@pmtool/api-client';
import { Button, FormField, Input, Modal, Select, useToast } from '@pmtool/ui';
import { useRouter } from '../../i18n/navigation';
import { departmentOptions, reportsBelow } from './org-chart';
import { useHr } from './use-hr';

interface FormState {
  fullName: string;
  employeeCode: string;
  jobTitle: string;
  departmentId: string;
  managerId: string;
  userId: string;
  workEmail: string;
  workPhone: string;
  startDate: string;
  endDate: string;
  contractType: ContractType | '';
  status: EmploymentStatus;
  positions: PositionRow[];
}

interface PositionRow {
  /** Local key for React; not sent. */
  key: string;
  departmentId: string;
  jobTitle: string;
  managerId: string;
}

let rowSeq = 0;
const newRow = (p?: Partial<PositionRow>): PositionRow => ({
  key: `row-${++rowSeq}`,
  departmentId: p?.departmentId ?? '',
  jobTitle: p?.jobTitle ?? '',
  managerId: p?.managerId ?? '',
});

const fromEmployee = (e?: EmployeeDto): FormState => ({
  fullName: e?.fullName ?? '',
  employeeCode: e?.employeeCode ?? '',
  jobTitle: e?.jobTitle ?? '',
  departmentId: e?.departmentId ?? '',
  managerId: e?.managerId ?? '',
  userId: e?.userId ?? '',
  workEmail: e?.workEmail ?? '',
  workPhone: e?.workPhone ?? '',
  startDate: e?.startDate ?? '',
  endDate: e?.endDate ?? '',
  contractType: e?.contractType ?? '',
  status: e?.status ?? 'ACTIVE',
  positions: (e?.positions ?? []).map((p) =>
    newRow({
      departmentId: p.departmentId,
      jobTitle: p.jobTitle ?? '',
      managerId: p.managerId ?? '',
    }),
  ),
});

/** Create a record, or edit the work information of `employee`. OWNER/ADMIN only (the API enforces it). */
export function EmployeeFormModal({
  orgSlug,
  open,
  onClose,
  employee,
}: {
  orgSlug: string;
  open: boolean;
  onClose: () => void;
  employee?: EmployeeDto;
}) {
  const t = useTranslations('hr.employeeForm');
  const tContract = useTranslations('hr.contract');
  const tStatus = useTranslations('hr.status');
  const tCommon = useTranslations('common');
  const toast = useToast();
  const router = useRouter();
  const { employees, departments } = useHr(orgSlug);
  const { data: members } = useOrganizationMembers(orgSlug);
  const create = useCreateEmployee(orgSlug);
  const update = useUpdateEmployee(orgSlug);
  const [form, setForm] = useState<FormState>(() => fromEmployee(employee));

  useEffect(() => {
    if (open) setForm(fromEmployee(employee));
  }, [open, employee]);

  const deptOptions = useMemo(() => departmentOptions(departments), [departments]);
  const managerOptions = useMemo(() => {
    const blocked = employee ? reportsBelow(employees, employee.id) : new Set<string>();
    return employees.filter(
      (e) => e.id !== employee?.id && !blocked.has(e.id) && e.status !== 'TERMINATED',
    );
  }, [employees, employee]);
  // A secondary position reports to its manager as a leaf, so only "not themselves" matters there.
  const positionManagerOptions = useMemo(
    () => employees.filter((e) => e.id !== employee?.id && e.status !== 'TERMINATED'),
    [employees, employee],
  );
  const accountOptions = useMemo(() => {
    const linked = new Set(
      employees.filter((e) => e.userId && e.id !== employee?.id).map((e) => e.userId),
    );
    return (members ?? []).filter((m) => !linked.has(m.userId));
  }, [members, employees, employee]);

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  function set<K extends keyof FormState>(key: K) {
    return {
      value: form[key],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value })),
    };
  }

  function onAccountChange(userId: string) {
    setForm((f) => {
      const member = members?.find((m) => m.userId === userId);
      return {
        ...f,
        userId,
        // Prefill from the account when the fields are still empty.
        fullName: f.fullName || member?.user?.fullName || '',
        workEmail: f.workEmail || member?.user?.email || '',
      };
    });
  }

  function setPosition(key: string, patch: Partial<PositionRow>) {
    setForm((f) => ({
      ...f,
      positions: f.positions.map((p) => (p.key === key ? { ...p, ...patch } : p)),
    }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      ...form,
      contractType: form.contractType === '' ? undefined : form.contractType,
      // Rows left without a department are dropped rather than rejected.
      positions: form.positions
        .filter((p) => p.departmentId)
        .map(({ departmentId, jobTitle, managerId }) => ({ departmentId, jobTitle, managerId })),
    };
    if (employee) {
      update.mutate(
        {
          id: employee.id,
          ...body,
          contractType: form.contractType === '' ? null : form.contractType,
        },
        {
          onSuccess: () => {
            toast.success(t('saved'));
            onClose();
          },
        },
      );
    } else {
      create.mutate(body, {
        onSuccess: (created) => {
          toast.success(t('saved'));
          onClose();
          router.push(`/${orgSlug}/people/employees/${created.id}`);
        },
      });
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={employee ? t('editTitle') : t('createTitle')}
      className="max-w-2xl"
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('fullName')} htmlFor="emp-name">
            <Input id="emp-name" required maxLength={160} {...set('fullName')} />
          </FormField>
          <FormField label={t('employeeCode')} htmlFor="emp-code">
            <Input id="emp-code" maxLength={40} {...set('employeeCode')} />
          </FormField>
          <FormField label={t('jobTitle')} htmlFor="emp-title">
            <Input id="emp-title" maxLength={160} {...set('jobTitle')} />
          </FormField>
          <FormField label={t('department')} htmlFor="emp-dept">
            <Select id="emp-dept" {...set('departmentId')}>
              <option value="">{t('none')}</option>
              {deptOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {'  '.repeat(d.depth)}
                  {d.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('manager')} htmlFor="emp-manager">
            <Select id="emp-manager" {...set('managerId')}>
              <option value="">{t('none')}</option>
              {managerOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                  {m.jobTitle ? ` — ${m.jobTitle}` : ''}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('account')} htmlFor="emp-account" hint={t('accountHint')}>
            <Select
              id="emp-account"
              value={form.userId}
              onChange={(e) => onAccountChange(e.target.value)}
            >
              <option value="">{t('noAccount')}</option>
              {accountOptions.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.user?.fullName} ({m.user?.email})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('workEmail')} htmlFor="emp-email">
            <Input id="emp-email" type="email" maxLength={254} {...set('workEmail')} />
          </FormField>
          <FormField label={t('workPhone')} htmlFor="emp-phone">
            <Input id="emp-phone" type="tel" maxLength={40} {...set('workPhone')} />
          </FormField>
          <FormField label={t('startDate')} htmlFor="emp-start">
            <Input id="emp-start" type="date" {...set('startDate')} />
          </FormField>
          <FormField label={t('endDate')} htmlFor="emp-end">
            <Input id="emp-end" type="date" min={form.startDate || undefined} {...set('endDate')} />
          </FormField>
          <FormField label={t('contractType')} htmlFor="emp-contract">
            <Select id="emp-contract" {...set('contractType')}>
              <option value="">{t('none')}</option>
              {CONTRACT_TYPES.map((c) => (
                <option key={c} value={c}>
                  {tContract(c)}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('status')} htmlFor="emp-status">
            <Select id="emp-status" {...set('status')}>
              {EMPLOYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {tStatus(s)}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <fieldset className="rounded-md border border-line p-3">
          <legend className="px-1 text-sm font-medium text-ink-primary">{t('positions')}</legend>
          <p className="mb-2 text-xs text-ink-secondary">{t('positionsHint')}</p>
          <div className="flex flex-col gap-3">
            {form.positions.map((row, i) => {
              const taken = new Set(
                [
                  form.departmentId,
                  ...form.positions.filter((p) => p.key !== row.key).map((p) => p.departmentId),
                ].filter(Boolean),
              );
              return (
                <div
                  key={row.key}
                  className="grid grid-cols-1 gap-2 border-b border-line pb-3 last:border-0 last:pb-0 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center sm:border-0 sm:pb-0"
                >
                  <Select
                    aria-label={t('positionDepartment', { n: i + 1 })}
                    value={row.departmentId}
                    onChange={(e) => setPosition(row.key, { departmentId: e.target.value })}
                  >
                    <option value="">{t('pickDepartment')}</option>
                    {deptOptions
                      .filter((d) => d.id === row.departmentId || !taken.has(d.id))
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {'  '.repeat(d.depth)}
                          {d.name}
                        </option>
                      ))}
                  </Select>
                  <Input
                    aria-label={t('positionTitle', { n: i + 1 })}
                    placeholder={t('jobTitle')}
                    maxLength={160}
                    value={row.jobTitle}
                    onChange={(e) => setPosition(row.key, { jobTitle: e.target.value })}
                  />
                  <Select
                    aria-label={t('positionManager', { n: i + 1 })}
                    value={row.managerId}
                    onChange={(e) => setPosition(row.key, { managerId: e.target.value })}
                  >
                    <option value="">{t('noPositionManager')}</option>
                    {positionManagerOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName}
                        {m.jobTitle ? ` — ${m.jobTitle}` : ''}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t('removePosition', { n: i + 1 })}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        positions: f.positions.filter((p) => p.key !== row.key),
                      }))
                    }
                  >
                    ✕
                  </Button>
                </div>
              );
            })}
          </div>
          {form.positions.length < MAX_SECONDARY_POSITIONS && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => setForm((f) => ({ ...f, positions: [...f.positions, newRow()] }))}
            >
              {t('addPosition')}
            </Button>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error instanceof ApiError ? error.message : String(error)}
          </p>
        )}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" disabled={pending}>
            {tCommon('save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
