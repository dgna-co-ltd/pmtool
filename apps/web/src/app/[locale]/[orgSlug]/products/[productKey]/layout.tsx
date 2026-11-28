'use client';

import { useParams } from 'next/navigation';
import { ProductShell } from '../../../../../features/products/product-shell';

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  const { orgSlug, productKey } = useParams<{ orgSlug: string; productKey: string }>();
  return (
    <ProductShell orgSlug={orgSlug} productKey={productKey}>
      {children}
    </ProductShell>
  );
}
