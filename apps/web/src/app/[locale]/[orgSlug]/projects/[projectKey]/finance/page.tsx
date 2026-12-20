'use client';

import { useParams } from 'next/navigation';
import { ProjectFinance } from '../../../../../../features/finance/project-finance';

export default function ProjectFinancePage() {
  const { orgSlug, projectKey } = useParams<{ orgSlug: string; projectKey: string }>();
  return <ProjectFinance orgSlug={orgSlug} projectKey={projectKey} />;
}
