'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ApiError,
  useCreateProgram,
  useOrganizationMembers,
  usePrograms,
  useProjects,
  useUpdateProgram,
} from '@pmtool/api-client';
import {
  PROJECT_STATUSES,
  programKeySchema,
  type ProgramDto,
  type ProjectStatus,
  type TaskPriority,
} from '@pmtool/shared-types';
import { Button, FormField, Input, Modal, Select } from '@pmtool/ui';
import { useRouter } from '../../i18n/navigation';
import { dateInputToIso, isoToDateInput } from '../../lib/date-input';
import { PrioritySelect } from '../projects/priority-select';

function slugifyKey(value: string): string {
  return value
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/Đ/g, 'D')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    // Initials of the words, numbers kept whole: "Chuyển đổi số 2027" → CDS2027.
    .map((w) => (/^[0-9]+$/.test(w) ? w : w[0]))
    .join('')
    .replace(/^[0-9]+/, '')
    .slice(0, 10);
}

interface FormState {
  name: string;
  key: string;
  description: string;
  managerId: string;
  startDate: string;
  targetEndDate: string;
  status: ProjectStatus;
  priority: TaskPriority;
  projectIds: string[];
}

const EMPTY: FormState = {
  name: '',
  key: '',
  description: '',
  managerId: '',
  startDate: '',
  targetEndDate: '',
  status: 'ACTIVE',
  priority: 'MEDIUM',
  projectIds: [],
};

/** Creates a program (with its first projects), or edits one when `program` is given. */
export function ProgramFormModal({
  orgSlug,
  open,
  onClose,
  program,
}: {
  orgSlug: string;
  open: boolean;
  onClose: () => void;
  program?: ProgramDto;
}) {
  const t = useTranslations('programs.form');
  const tStatus = useTranslations('projects.status');
  const router = useRouter();
  const { data: members } = useOrganizationMembers(orgSlug);
  const { data: projects } = useProjects(program ? undefined : orgSlug);
  const { data: programs } = usePrograms(program ? undefined : orgSlug);
  const create = useCreateProgram(orgSlug);
  const update = useUpdateProgram(orgSlug, program?.key);
  const mutation = program ? update : create;
  const [form, setForm] = useState<FormState>(EMPTY);
  const [keyTouched, setKeyTouched] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setKeyTouched(false);
    setKeyError(null);
    mutation.reset();
    setForm(
      program
        ? {
            name: program.name,
            key: program.key,
            description: program.description ?? '',
            managerId: program.managerId ?? '',
            startDate: isoToDateInput(program.startDate),
            targetEndDate: isoToDateInput(program.targetEndDate),
            status: program.status,
            priority: program.priority,
            projectIds: [],
          }
        : EMPTY,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, program]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const programName = new Map((programs ?? []).map((p) => [p.id, p.name]));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const common = {
      name: form.name.trim(),
      priority: form.priority,
      startDate: form.startDate ? dateInputToIso(form.startDate) : undefined,
      targetEndDate: form.targetEndDate ? dateInputToIso(form.targetEndDate) : undefined,
    };
    if (program) {
      update.mutate(
        {
          ...common,
          description: form.description.trim() || null,
          managerId: form.managerId || null,
          status: form.status,
          startDate: common.startDate ?? null,
          targetEndDate: common.targetEndDate ?? null,
        },
        { onSuccess: onClose },
      );
      return;
    }
    const key = programKeySchema.safeParse(form.key);
    if (!key.success) {
      setKeyError(key.error.issues[0]?.message ?? t('keyHint'));
      return;
    }
    create.mutate(
      {
        ...common,
        key: key.data,
        description: form.description.trim() || undefined,
        managerId: form.managerId || undefined,
        projectIds: form.projectIds.length > 0 ? form.projectIds : undefined,
      },
      {
        onSuccess: (created) => {
          onClose();
          router.push(`/${orgSlug}/programs/${created.key}`);
        },
      },
    );
  }

  return (
    <Modal open={open} onClose={onClose} title={program ? t('editTitle') : t('createTitle')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={t('name')} htmlFor="program-name">
          <Input
            id="program-name"
            required
            maxLength={160}
            value={form.name}
            onChange={(e) => {
              const name = e.target.value;
              setForm((f) => ({ ...f, name, key: program || keyTouched ? f.key : slugifyKey(name) }));
            }}
          />
        </FormField>

        {!program && (
          <FormField label={t('key')} htmlFor="program-key" hint={t('keyHint')} error={keyError ?? undefined}>
            <Input
              id="program-key"
              invalid={!!keyError}
              value={form.key}
              onChange={(e) => {
                setKeyTouched(true);
                setKeyError(null);
                set('key', e.target.value.toUpperCase());
              }}
            />
          </FormField>
        )}

        <FormField label={t('description')} htmlFor="program-description">
          <textarea
            id="program-description"
            rows={3}
            maxLength={2000}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            className="w-full glass-field rounded-md border border-line-glass px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </FormField>

        <FormField label={t('manager')} htmlFor="program-manager">
          <Select id="program-manager" value={form.managerId} onChange={(e) => set('managerId', e.target.value)}>
            <option value="">{t('none')}</option>
            {(members ?? []).map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user?.fullName ?? m.userId}
              </option>
            ))}
          </Select>
        </FormField>

        <PrioritySelect id="program-priority" value={form.priority} onChange={(v) => set('priority', v)} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('startDate')} htmlFor="program-start" hint={t('datesHint')}>
            <Input
              id="program-start"
              type="date"
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
            />
          </FormField>
          <FormField label={t('targetEndDate')} htmlFor="program-end">
            <Input
              id="program-end"
              type="date"
              value={form.targetEndDate}
              onChange={(e) => set('targetEndDate', e.target.value)}
            />
          </FormField>
        </div>

        {program && (
          <FormField label={t('status')} htmlFor="program-status">
            <Select
              id="program-status"
              value={form.status}
              onChange={(e) => set('status', e.target.value as ProjectStatus)}
            >
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {tStatus(s)}
                </option>
              ))}
            </Select>
          </FormField>
        )}

        {!program && projects && projects.length > 0 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium text-ink-primary">{t('projects')}</legend>
            <div className="max-h-48 overflow-y-auto rounded-md border border-line-glass p-2">
              {projects.map((p) => (
                <label key={p.id} className="flex items-center gap-2 py-1 text-sm text-ink-primary">
                  <input
                    type="checkbox"
                    checked={form.projectIds.includes(p.id)}
                    onChange={(e) =>
                      set(
                        'projectIds',
                        e.target.checked ? [...form.projectIds, p.id] : form.projectIds.filter((id) => id !== p.id),
                      )
                    }
                  />
                  <span className="font-mono text-xs text-ink-muted">{p.key}</span>
                  <span className="min-w-0 truncate">{p.name}</span>
                  {p.programId && programName.get(p.programId) && (
                    <span className="shrink-0 text-xs text-ink-muted">
                      ({t('inOther', { program: programName.get(p.programId)! })})
                    </span>
                  )}
                </label>
              ))}
            </div>
            <p className="text-xs text-ink-muted">{t('projectsHint')}</p>
          </fieldset>
        )}

        {mutation.isError && (
          <p role="alert" className="text-sm text-danger">
            {mutation.error instanceof ApiError ? mutation.error.message : t('error')}
          </p>
        )}

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={mutation.isPending || !form.name.trim()}>
            {program ? t('save') : t('create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
