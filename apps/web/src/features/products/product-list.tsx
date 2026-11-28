'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useProducts } from '@pmtool/api-client';
import { Badge, Button, Card, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { CreateProductModal } from './create-product-modal';
import { usePermissions } from '../projects/use-permissions';

const STATUS_VARIANT = {
  ACTIVE: 'success',
  ARCHIVED: 'neutral',
} as const;

export function ProductList({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('products.list');
  const tStatus = useTranslations('products.status');
  const { data: products, isLoading } = useProducts(orgSlug);
  const { canManage } = usePermissions(orgSlug);
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        {canManage && <Button onClick={() => setCreateOpen(true)}>{t('create')}</Button>}
      </div>

      <Card className="mt-6">
        {isLoading ? null : products && products.length > 0 ? (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Mã</TableHeaderCell>
                <TableHeaderCell>Tên</TableHeaderCell>
                <TableHeaderCell>Trạng thái</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {products.map((product) => (
                <TableRow key={product.id}>
                  <TableCell>
                    <Link
                      href={`/${orgSlug}/products/${product.key}`}
                      className="font-mono text-xs font-semibold text-ink-primary hover:underline"
                    >
                      {product.key}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link href={`/${orgSlug}/products/${product.key}`} className="hover:underline">
                      {product.name}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[product.status]}>{tStatus(product.status)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="p-6 text-sm text-ink-secondary">{t('empty')}</p>
        )}
      </Card>

      <CreateProductModal orgSlug={orgSlug} open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
