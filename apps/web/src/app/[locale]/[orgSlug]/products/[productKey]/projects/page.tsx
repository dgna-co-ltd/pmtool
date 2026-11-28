'use client';

import { useParams } from 'next/navigation';
import { ProductProjectsView } from '../../../../../../features/products/product-projects-view';

export default function ProductProjectsPage() {
  const { orgSlug, productKey } = useParams<{ orgSlug: string; productKey: string }>();
  return <ProductProjectsView orgSlug={orgSlug} productKey={productKey} />;
}
