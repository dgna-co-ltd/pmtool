'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  useApproveProductResearch,
  useOrganizationMembers,
  useProductResearch,
  useUpsertProductResearch,
  ApiError,
} from '@pmtool/api-client';
import { Badge, Button, Card, FormField, Input, Select } from '@pmtool/ui';
import { usePermissions } from '../projects/use-permissions';

const TEXTAREA_CLASS =
  'mt-0 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus';

interface FormState {
  background: string;
  researchFindings: string;
  proposedSolution: string;
  alternativesConsidered: string;
  timelineSummary: string;
  budgetSummary: string;
  assumptions: string;
  constraints: string;
  sponsorName: string;
  productOwnerId: string;
}

const EMPTY_FORM: FormState = {
  background: '',
  researchFindings: '',
  proposedSolution: '',
  alternativesConsidered: '',
  timelineSummary: '',
  budgetSummary: '',
  assumptions: '',
  constraints: '',
  sponsorName: '',
  productOwnerId: '',
};

export function ProductResearchView({ orgSlug, productKey }: { orgSlug: string; productKey: string }) {
  const t = useTranslations('productResearch');
  const { data: research, isLoading } = useProductResearch(orgSlug, productKey);
  const { data: members } = useOrganizationMembers(orgSlug);
  const upsertResearch = useUpsertProductResearch(orgSlug, productKey);
  const approveResearch = useApproveProductResearch(orgSlug, productKey);
  const { canManage, canSponsor } = usePermissions(orgSlug);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  useEffect(() => {
    if (!research) return;
    setForm({
      background: research.background ?? '',
      researchFindings: research.researchFindings ?? '',
      proposedSolution: research.proposedSolution ?? '',
      alternativesConsidered: research.alternativesConsidered ?? '',
      timelineSummary: research.timelineSummary ?? '',
      budgetSummary: research.budgetSummary ?? '',
      assumptions: research.assumptions ?? '',
      constraints: research.constraints ?? '',
      sponsorName: research.sponsorName ?? '',
      productOwnerId: research.productOwnerId ?? '',
    });
  }, [research]);

  if (isLoading) return null;

  function field(key: keyof FormState) {
    return {
      value: form[key],
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement | HTMLSelectElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value })),
    };
  }

  function handleSave() {
    upsertResearch.mutate({
      background: form.background,
      researchFindings: form.researchFindings,
      proposedSolution: form.proposedSolution,
      alternativesConsidered: form.alternativesConsidered,
      timelineSummary: form.timelineSummary,
      budgetSummary: form.budgetSummary,
      assumptions: form.assumptions,
      constraints: form.constraints,
      sponsorName: form.sponsorName,
      productOwnerId: form.productOwnerId || undefined,
    });
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        {research?.status === 'APPROVED' ? (
          <Badge variant="success">{t('approved')}</Badge>
        ) : (
          <Badge variant="neutral">{t('draft')}</Badge>
        )}
      </div>

      {research?.status === 'APPROVED' && research.approvedBy && research.approvedAt && (
        <Card className="mt-4 p-4 text-sm text-ink-secondary">
          {t('approvedBanner', {
            name: research.approvedBy.fullName,
            date: new Date(research.approvedAt).toLocaleDateString(),
          })}
        </Card>
      )}

      <Card className="mt-6 p-6">
        <fieldset disabled={!canManage} className="flex min-w-0 flex-col gap-5 border-0 p-0">
          <FormField label={t('background')} htmlFor="research-background" hint={t('backgroundHint')}>
            <textarea id="research-background" rows={4} className={TEXTAREA_CLASS} {...field('background')} />
          </FormField>

          <FormField label={t('researchFindings')} htmlFor="research-findings" hint={t('researchFindingsHint')}>
            <textarea id="research-findings" rows={4} className={TEXTAREA_CLASS} {...field('researchFindings')} />
          </FormField>

          <FormField label={t('proposedSolution')} htmlFor="research-solution" hint={t('proposedSolutionHint')}>
            <textarea id="research-solution" rows={4} className={TEXTAREA_CLASS} {...field('proposedSolution')} />
          </FormField>

          <FormField label={t('alternativesConsidered')} htmlFor="research-alternatives">
            <textarea id="research-alternatives" rows={3} className={TEXTAREA_CLASS} {...field('alternativesConsidered')} />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t('timelineSummary')} htmlFor="research-timeline">
              <textarea id="research-timeline" rows={3} className={TEXTAREA_CLASS} {...field('timelineSummary')} />
            </FormField>
            <FormField label={t('budgetSummary')} htmlFor="research-budget">
              <Input id="research-budget" {...field('budgetSummary')} />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t('assumptions')} htmlFor="research-assumptions">
              <textarea id="research-assumptions" rows={3} className={TEXTAREA_CLASS} {...field('assumptions')} />
            </FormField>
            <FormField label={t('constraints')} htmlFor="research-constraints">
              <textarea id="research-constraints" rows={3} className={TEXTAREA_CLASS} {...field('constraints')} />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t('sponsorName')} htmlFor="research-sponsor">
              <Input id="research-sponsor" {...field('sponsorName')} />
            </FormField>
            <FormField label={t('productOwner')} htmlFor="research-owner">
              <Select id="research-owner" {...field('productOwnerId')}>
                <option value="">{t('productOwnerNone')}</option>
                {(members ?? []).map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user?.fullName}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          {(upsertResearch.isError || approveResearch.isError) && (
            <p role="alert" className="text-sm text-danger">
              {(upsertResearch.error ?? approveResearch.error) instanceof ApiError
                ? (upsertResearch.error ?? approveResearch.error)?.message
                : 'Có lỗi xảy ra'}
            </p>
          )}

          {canManage && (
            <div className="flex justify-end gap-3">
              {canSponsor && research?.status === 'DRAFT' && (
                <Button
                  variant="outline"
                  disabled={approveResearch.isPending}
                  onClick={() => approveResearch.mutate()}
                >
                  {t('approve')}
                </Button>
              )}
              <Button disabled={upsertResearch.isPending} onClick={handleSave}>
                {t('save')}
              </Button>
            </div>
          )}
        </fieldset>
      </Card>
    </div>
  );
}
