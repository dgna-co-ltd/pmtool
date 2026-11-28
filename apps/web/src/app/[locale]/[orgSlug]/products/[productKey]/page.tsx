'use client';

import { useParams } from 'next/navigation';
import { ProductOverview } from '../../../../../features/products/product-overview';

export default function ProductOverviewPage() {
  const { orgSlug, productKey } = useParams<{ orgSlug: string; productKey: string }>();
  return <ProductOverview orgSlug={orgSlug} productKey={productKey} />;
}
