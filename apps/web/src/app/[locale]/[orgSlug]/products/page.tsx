'use client';

import { useParams } from 'next/navigation';
import { ProductList } from '../../../../features/products/product-list';

export default function ProductsPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <ProductList orgSlug={orgSlug} />;
}
