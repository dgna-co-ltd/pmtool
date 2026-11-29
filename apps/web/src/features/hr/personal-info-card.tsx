'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { GENDERS, type EmployeePersonalDto, type Gender } from '@pmtool/shared-types';
import { ApiError, useEmployeePersonal, useUpsertEmployeePersonal } from '@pmtool/api-client';
import { Button, Card, FormField, Input, Select, useToast } from '@pmtool/ui';
import { formatDay } from './use-hr';

const TEXT_FIELDS = [
  'dateOfBirth',
  'gender',
  'address',
  'personalPhone',
  'personalEmail',
  'emergencyContactName',
  'emergencyContactRelation',
  'emergencyContactPhone',
  'idNumber',
  'idIssueDate',
  'idIssuePlace',
  'taxCode',
  'socialInsuranceNumber',
  'bankAccountNumber',
  'bankName',
] as const;
type Field = (typeof TEXT_FIELDS)[number];
type FormState = Record<Field, string>;

const IDENTITY_SECRETS: readonly Field[] = [
  'idNumber',
  'taxCode',
  'socialInsuranceNumber',
  'bankAccountNumber',
];
const DATE_FIELDS: readonly Field[] = ['dateOfBirth', 'idIssueDate'];

const GROUPS: { key: 'basic' | 'emergency' | 'identity'; fields: Field[] }[] = [
  { key: 'basic', fields: ['dateOfBirth', 'gender', 'personalPhone', 'personalEmail', 'address'] },
  {
    key: 'emergency',
    fields: ['emergencyContactName', 'emergencyContactRelation', 'emergencyContactPhone'],
  },
  {
    key: 'identity',
    fields: [
      'idNumber',
      'idIssueDate',
      'idIssuePlace',
      'taxCode',
      'socialInsuranceNumber',
      'bankAccountNumber',
      'bankName',
    ],
  },
];

const toForm = (p?: EmployeePersonalDto): FormState =>
  Object.fromEntries(
    TEXT_FIELDS.map((f) => [f, (p?.[f] as string | null | undefined) ?? '']),
  ) as FormState;

/** Keeps the last 4 characters so a person can recognise their own number without it being on screen. */
const mask = (v: string) =>
  v.length <= 4 ? '••••' : `${'•'.repeat(Math.min(v.length - 4, 8))}${v.slice(-4)}`;

/**
 * The gated part of a record. Render it only for OWNER/ADMIN or the person themselves — the API refuses
 * everyone else, and the data is never cached once the page is left.
 */
export function PersonalInfoCard({
  orgSlug,
  employeeId,
  isSelf,
}: {
  orgSlug: string;
  employeeId: string;
  isSelf: boolean;
}) {
  const t = useTranslations('hr.personal');
  const tGender = useTranslations('hr.gender');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const toast = useToast();
  const { data: personal, isLoading, error } = useEmployeePersonal(orgSlug, employeeId);
  const save = useUpsertEmployeePersonal(orgSlug, employeeId);
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [form, setForm] = useState<FormState>(() => toForm());

  useEffect(() => {
    if (personal && !editing) setForm(toForm(personal));
  }, [personal, editing]);

  if (isLoading) return null;
  if (error || !personal) {
    return (
      <Card className="p-6 text-sm text-danger">
        {error instanceof ApiError ? error.message : String(error ?? '')}
      </Card>
    );
  }

  const identityOff = !personal.identityAvailable;

  function display(field: Field): string | null {
    const raw = personal?.[field] as string | null | undefined;
    if (!raw) return null;
    if (field === 'gender') return tGender(raw as Gender);
    if (DATE_FIELDS.includes(field)) return formatDay(raw, locale);
    if (IDENTITY_SECRETS.includes(field) && !revealed) return mask(raw);
    return raw;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body: Record<string, string | null> = {};
    for (const f of TEXT_FIELDS) {
      // Identity numbers cannot be written without the server key; leave them out rather than fail the save.
      if (identityOff && IDENTITY_SECRETS.includes(f)) continue;
      body[f] = form[f] === '' ? null : form[f];
    }
    save.mutate(body, {
      onSuccess: () => {
        toast.success(t('saved'));
        setEditing(false);
      },
      onError: (err) => toast.error(err instanceof ApiError ? err.message : String(err)),
    });
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink-primary">{t('title')}</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            {isSelf ? t('selfNote') : t('privacyNote')}
          </p>
        </div>
        {!editing && (
          <div className="flex gap-2">
            {!identityOff && IDENTITY_SECRETS.some((f) => personal[f]) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRevealed((v) => !v)}
                aria-pressed={revealed}
              >
                {revealed ? t('hide') : t('show')}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              {t('edit')}
            </Button>
          </div>
        )}
      </div>

      {editing ? (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-6">
          {GROUPS.map((group) => (
            <fieldset key={group.key} className="min-w-0 border-0 p-0">
              <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {t(group.key)}
              </legend>
              {group.key === 'identity' && (
                <p className={`mb-3 text-xs ${identityOff ? 'text-warning' : 'text-ink-muted'}`}>
                  {identityOff ? t('identityUnavailable') : t('identityNote')}
                </p>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {group.fields.map((f) => {
                  const disabled = identityOff && IDENTITY_SECRETS.includes(f);
                  const id = `personal-${f}`;
                  const common = {
                    id,
                    value: form[f],
                    disabled,
                    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                      setForm((s) => ({ ...s, [f]: e.target.value })),
                  };
                  return (
                    <FormField
                      key={f}
                      label={t(f)}
                      htmlFor={id}
                      className={f === 'address' ? 'sm:col-span-2' : undefined}
                    >
                      {f === 'gender' ? (
                        <Select {...common}>
                          <option value="">—</option>
                          {GENDERS.map((g) => (
                            <option key={g} value={g}>
                              {tGender(g)}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          {...common}
                          type={
                            DATE_FIELDS.includes(f)
                              ? 'date'
                              : f === 'personalEmail'
                                ? 'email'
                                : 'text'
                          }
                          autoComplete="off"
                          maxLength={f === 'address' ? 500 : 200}
                        />
                      )}
                    </FormField>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="flex justify-end gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setForm(toForm(personal));
              }}
            >
              {tCommon('cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {tCommon('save')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-col gap-5">
          {GROUPS.map((group) => (
            <section key={group.key}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {t(group.key)}
              </h3>
              {group.key === 'identity' && identityOff ? (
                <p className="text-sm text-warning">{t('identityUnavailable')}</p>
              ) : (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                  {group.fields.map((f) => (
                    <div key={f} className={f === 'address' ? 'sm:col-span-2' : undefined}>
                      <dt className="text-xs text-ink-secondary">{t(f)}</dt>
                      <dd className="text-sm text-ink-primary">
                        {display(f) ?? <span className="text-ink-muted">—</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          ))}
          {personal.updatedAt && (
            <p className="text-xs text-ink-muted">
              {t('lastUpdated', { date: new Date(personal.updatedAt).toLocaleString(locale) })}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
