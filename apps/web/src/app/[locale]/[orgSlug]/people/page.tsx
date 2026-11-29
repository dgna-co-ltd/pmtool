'use client';

import { useParams } from 'next/navigation';
import { OrgChartView } from '../../../../features/hr/org-chart-view';

export default function OrgChartPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <OrgChartView orgSlug={orgSlug} />;
}
