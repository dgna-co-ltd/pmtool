'use client';

import { useParams } from 'next/navigation';
import { FinanceOverview } from '../../../../features/finance/finance-overview';

export default function FinancePage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <FinanceOverview orgSlug={orgSlug} />;
}
