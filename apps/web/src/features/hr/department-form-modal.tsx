'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { DepartmentDto } from '@pmtool/shared-types';
import { ApiError, useCreateDepartment, useUpdateDepartment } from '@pmtool/api-client';
import { Button, FormField, Input, Modal, Select, useToast } from '@pmtool/ui';
import { departmentOptions } from './org-chart';
import { useHr } from './use-hr';

interface FormState {
  name: string;
  code: string;
  description: string;
  parentId: string;
  headId: string;
}

const fromDepartment = (d?: DepartmentDto, parentId?: string): FormState => ({
  name: d?.name ?? '',
  code: d?.code ?? '',
  description: d?.description ?? '',
  parentId: d?.parentId ?? parentId ?? '',
  headId: d?.headId ?? '',
});

export function DepartmentFormModal({
  orgSlug,
  open,
  onClose,
  department,
}: {
  orgSlug: string;
  open: boolean;
  onClose: () => void;
  department?: DepartmentDto;
}) {
  const t = useTranslations('hr.departments');
  const tCommon = useTranslations('common');
  const toast = useToast();
  const { departments, employees } = useHr(orgSlug);
  const create = useCreateDepartment(orgSlug);
  const update = useUpdateDepartment(orgSlug);
  const [form, setForm] = useState<FormState>(() => fromDepartment(department));

  useEffect(() => {
    if (open) setForm(fromDepartment(department));
  }, [open, department]);

  // A department cannot move under itself or anything below it.
  const parents = useMemo(
    () => departmentOptions(departments, department?.id),
    [departments, department],
  );
  const heads = useMemo(
    () =>
      employees
        .filter((e) => e.status !== 'TERMINATED' || e.id === department?.headId)
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi')),
    [employees, department],
  );
  const error = create.error ?? update.error;

  function set(key: keyof FormState) {
    return {
      value: form[key],
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
      ) => setForm((f) => ({ ...f, [key]: e.target.value })),
    };
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const done = {
      onSuccess: () => {
        toast.success(t('saved'));
        onClose();
      },
    };
    if (department) update.mutate({ id: department.id, ...form }, done);
    else create.mutate(form, done);
  }

  return (
    <Modal open={open} onClose={onClose} title={department ? t('editTitle') : t('createTitle')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={t('name')} htmlFor="dept-name">
          <Input id="dept-name" required maxLength={160} {...set('name')} />
        </FormField>
        <FormField label={t('code')} htmlFor="dept-code">
          <Input id="dept-code" maxLength={20} {...set('code')} />
        </FormField>
        <FormField label={t('parent')} htmlFor="dept-parent">
          <Select id="dept-parent" {...set('parentId')}>
            <option value="">{t('parentNone')}</option>
            {parents.map((d) => (
              <option key={d.id} value={d.id}>
                {'  '.repeat(d.depth)}
                {d.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label={t('head')} htmlFor="dept-head">
          <Select id="dept-head" {...set('headId')}>
            <option value="">{t('headNone')}</option>
            {heads.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
                {e.jobTitle ? ` — ${e.jobTitle}` : ''}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label={t('description')} htmlFor="dept-desc">
          <textarea
            id="dept-desc"
            rows={3}
            maxLength={2000}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
            {...set('description')}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error instanceof ApiError ? error.message : String(error)}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" disabled={create.isPending || update.isPending}>
            {tCommon('save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
