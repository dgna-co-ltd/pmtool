'use client';

import { useTranslations } from 'next-intl';
import { useProduct, useProductProjects, useProductResearch } from '@pmtool/api-client';
import { Badge, Card } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';

const RESEARCH_STATUS_VARIANT = {
  DRAFT: 'neutral',
  APPROVED: 'success',
} as const;

export function ProductOverview({ orgSlug, productKey }: { orgSlug: string; productKey: string }) {
  const t = useTranslations('products.overview');
  const tResearch = useTranslations('productResearch');
  const { data: product } = useProduct(orgSlug, productKey);
  const { data: research } = useProductResearch(orgSlug, productKey);
  const { data: projects } = useProductProjects(orgSlug, productKey);
  const base = `/${orgSlug}/products/${productKey}`;

  return (
    <div className="flex flex-col gap-6">
      <Card className="p-6">
        <h2 className="text-sm font-semibold text-ink-primary">{t('infoTitle')}</h2>
        <p className="mt-2 text-sm text-ink-secondary">{product?.description || t('descriptionEmpty')}</p>
      </Card>

      <Card className="p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-primary">{t('researchStatusTitle')}</h2>
          {research ? (
            <Badge variant={RESEARCH_STATUS_VARIANT[research.status]}>
              {research.status === 'APPROVED' ? tResearch('approved') : tResearch('draft')}
            </Badge>
          ) : null}
        </div>
        <p className="mt-2 text-sm text-ink-secondary">{research ? research.proposedSolution || '' : t('noResearch')}</p>
        <Link href={`${base}/research`} className="mt-3 inline-block text-sm font-medium text-action-primary hover:underline">
          {t('viewResearch')}
        </Link>
      </Card>

      <Card className="p-6">
        <h2 className="text-sm font-semibold text-ink-primary">{t('projectsTitle')}</h2>
        <p className="mt-2 text-sm text-ink-secondary">{t('projectsCount', { count: projects?.length ?? 0 })}</p>
        <Link href={`${base}/projects`} className="mt-3 inline-block text-sm font-medium text-action-primary hover:underline">
          {t('viewProjects')}
        </Link>
      </Card>
    </div>
  );
}
