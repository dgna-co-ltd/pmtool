'use client';

import { useParams } from 'next/navigation';
import { ProductResearchView } from '../../../../../../features/products/product-research-view';

export default function ProductResearchPage() {
  const { orgSlug, productKey } = useParams<{ orgSlug: string; productKey: string }>();
  return <ProductResearchView orgSlug={orgSlug} productKey={productKey} />;
}
