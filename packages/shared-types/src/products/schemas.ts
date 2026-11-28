import { z } from 'zod';
import { PRODUCT_STATUSES } from '../common/enums';
import { projectKeySchema } from '../projects/schemas';

export const productKeySchema = projectKeySchema;

export const createProductSchema = z.object({
  key: productKeySchema,
  name: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
});
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const productSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  key: productKeySchema,
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(PRODUCT_STATUSES),
  createdById: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductDto = z.infer<typeof productSchema>;

/** Spawns a new Project to implement an approved Product's research/design. */
export const spawnProjectFromProductSchema = z.object({
  key: projectKeySchema,
  name: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
});
export type SpawnProjectFromProductInput = z.infer<
  typeof spawnProjectFromProductSchema
>;
