import { z } from 'zod';
import { CHARTER_STATUSES } from '../common/enums';

export const upsertProductResearchSchema = z.object({
  background: z.string().max(20_000).optional(),
  researchFindings: z.string().max(20_000).optional(),
  proposedSolution: z.string().max(20_000).optional(),
  alternativesConsidered: z.string().max(20_000).optional(),
  timelineSummary: z.string().max(20_000).optional(),
  budgetSummary: z.string().max(2_000).optional(),
  assumptions: z.string().max(20_000).optional(),
  constraints: z.string().max(20_000).optional(),
  sponsorName: z.string().max(300).optional(),
  productOwnerId: z.string().optional(),
});
export type UpsertProductResearchInput = z.infer<
  typeof upsertProductResearchSchema
>;

const productResearchUserSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  avatarUrl: z.string().nullable(),
});

export const productResearchSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  productId: z.string(),
  background: z.string().nullable(),
  researchFindings: z.string().nullable(),
  proposedSolution: z.string().nullable(),
  alternativesConsidered: z.string().nullable(),
  timelineSummary: z.string().nullable(),
  budgetSummary: z.string().nullable(),
  assumptions: z.string().nullable(),
  constraints: z.string().nullable(),
  sponsorName: z.string().nullable(),
  productOwnerId: z.string().nullable(),
  productOwner: productResearchUserSchema.nullable().optional(),
  status: z.enum(CHARTER_STATUSES),
  approvedById: z.string().nullable(),
  approvedBy: productResearchUserSchema.nullable().optional(),
  approvedAt: z.string().nullable(),
  createdById: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductResearchDto = z.infer<typeof productResearchSchema>;
