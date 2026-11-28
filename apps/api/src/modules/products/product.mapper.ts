import { Product } from '@prisma/client';
import { ProductDto } from '@pmtool/shared-types';

export function toProductDto(product: Product): ProductDto {
  return {
    id: product.id,
    organizationId: product.organizationId,
    key: product.key,
    name: product.name,
    description: product.description,
    status: product.status,
    createdById: product.createdById,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}
